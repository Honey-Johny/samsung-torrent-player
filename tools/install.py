"""Sign the two release components with a local Samsung TV profile, then deploy."""
import argparse
import ipaddress
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET


def tool(sdk, relative):
    name = relative + (".exe" if os.name == "nt" else "")
    candidate = sdk / "data" / "tools" / name
    if candidate.is_file():
        return str(candidate)
    found = shutil.which(Path(name).name)
    if found:
        return found
    raise SystemExit(f"Не найден {name}. Установите Tizen SDK или укажите --sdk (каталог sdktools).")


def run(*args, expect=None):
    result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    output = result.stdout.decode(errors="replace")
    print(output, end="")
    if result.returncode or (expect and not re.search(expect, output, re.IGNORECASE)):
        raise SystemExit(f"Команда {Path(args[0]).name} {args[1]} не подтвердила успех.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--tv", type=ipaddress.IPv4Address, help="IP телевизора")
    target.add_argument("--sign-only", action="store_true", help="Только собрать подписанный WGT")
    parser.add_argument("--profile", default="TorrentPlayer")
    parser.add_argument("--sdk", type=Path, default=Path.home()/".tizen-extension-platform/server/sdktools")
    parser.add_argument("--profiles", type=Path, help="Путь к profiles.xml")
    args = parser.parse_args()
    base = Path(__file__).resolve().parent
    ui, service = base/"player-ui.wgt", base/"engine.tpk"
    if not (ui.is_file() and service.is_file()):
        raise SystemExit("Распакуйте весь ZIP из Releases и запустите install.py из него.")
    registry = args.profiles or args.sdk/"sdk-data/profile/profiles.xml"
    if not registry.is_file():
        raise SystemExit("Создайте профиль Samsung в Certificate Manager или укажите --profiles.")
    if not any(p.get("name") == args.profile for p in ET.parse(registry).iter("profile")):
        raise SystemExit(f"В реестре отсутствует профиль {args.profile}. Проверьте --profile и --profiles.")
    tz = tool(args.sdk, "tizen-core/tz")
    serial = f"{args.tv}:26101"
    if args.tv:
        sdb = tool(args.sdk, "sdb")
        run(sdb, "connect", serial)
        devices = subprocess.check_output([sdb, "devices"], text=True)
        if not any(line.split()[:2] == [serial,"device"] for line in devices.splitlines()):
            raise SystemExit("SDB не видит указанный телевизор. Проверьте Developer Mode, Host PC IP и сеть.")
    output = base/"TorrentPlayer.wgt"
    # A fresh output prevents a failed pack from deploying an older signed file.
    with TemporaryDirectory(dir=base) as stage:
        built = Path(stage)/output.name
        run(tz, "pack", "-t", "wgt", "-s", args.profile, "-p", str(registry.resolve()),
            "-b", str(ui), "-k", str(service), "-o", str(built))
        if not built.is_file():
            raise SystemExit("SDK не создал подписанный WGT.")
        built.replace(output)
    if args.tv:
        run(tz, "install", "-e", serial, "-p", str(output), expect=r"\binstall completed\b")
        run(tz, "run", "-e", serial, "-p", "TvPeerPlay", expect=r"successfully launched")
        print("На телевизоре откройте Torrent Player. На главном экране появится QR-код.")
    else:
        print(f"Готово: {output}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, subprocess.SubprocessError, ET.ParseError) as error:
        sys.exit(str(error))
