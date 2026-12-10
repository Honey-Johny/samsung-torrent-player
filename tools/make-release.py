"""Assemble a portable signing kit, excluding all build-machine certificate files."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[1]
widget = root/"player/widget"
version = json.loads((root/"player/package.json").read_text())["version"]
dist = root/"dist"
dist.mkdir(exist_ok=True)
output = dist/f"TorrentPlayer-{version}-setup.zip"
with TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    with ZipFile(tmp/"player-ui.wgt", "w", ZIP_DEFLATED) as ui:
        for name in ["config.xml","index.html","icon.png","player.js","player.css"]:
            ui.write(widget/name, name)
        for file in sorted((widget/"fonts").glob("*")):
            if file.suffix in {".woff2",".txt",".css"}:
                ui.write(file, "fonts/"+file.name)
        ui.write(root/"player/ENGINE-LICENSE.txt","ENGINE-LICENSE.txt")
        for file in sorted((root/"licenses").glob("*.txt")):
            ui.write(file,"licenses/"+file.name)
        ui.write(root/"LICENSE","licenses/Torrent-Player.txt")
    with ZipFile(sys.argv[1]) as built, ZipFile(tmp/"engine.tpk","w", ZIP_DEFLATED) as service:
        names = ["tizen-manifest.xml","shared/res/icon.png","res/THIRD-PARTY-NOTICES.txt"]
        names += [n for n in built.namelist() if n.startswith("bin/") and n.endswith(".dll")]
        for name in sorted(names):
            service.writestr(name,built.read(name))
    with ZipFile(output,"w",ZIP_DEFLATED) as kit:
        for name in ["player-ui.wgt","engine.tpk"]:
            kit.write(tmp/name,name)
        kit.write(root/"tools/install.py","install.py")
        kit.write(root/"docs/INSTALL.md","INSTALL.md")
        kit.write(root/"LICENSE","LICENSE")
print(output)
