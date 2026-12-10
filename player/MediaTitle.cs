// Read container titles from verified pieces already held for playback.
using System;
using System.Text;

namespace TorrStreamTorrServer
{
    internal sealed class MediaTitle
    {
        readonly PieceStore store;
        readonly FileStat file;
        readonly byte[] header = new byte[16];
        int remaining = 512;
        bool durationOnly;
        double ticks, nanosPerTick = 1000000, milliseconds;
        internal static long ReadDuration(PieceStore store, FileStat file)
        {
            var p = new MediaTitle(store, file) { durationOnly = true };
            if (!p.Header(0, 8)) return 0;
            if (p.Number(0, 4) == 0x1A45DFA3)
            {
                p.Matroska(0, file.Length, 0);
                p.milliseconds = p.ticks * p.nanosPerTick / 1000000;
            }
            else if (p.Number(4, 4) == 0x66747970) p.Mp4(0, file.Length, 0);
            return p.milliseconds > 0 && p.milliseconds < long.MaxValue ? (long)p.milliseconds : 0;
        }
        MediaTitle(PieceStore store, FileStat file) { this.store = store; this.file = file; }

        internal static string Read(PieceStore store, FileStat file)
        {
            var p = new MediaTitle(store, file);
            if (!p.Header(0, 8)) return "";
            return p.Number(0, 4) == 0x1A45DFA3 ? p.Matroska(0, file.Length, 0) :
                p.Number(4, 4) == 0x66747970 ? p.Mp4(0, file.Length, 0) : "";
        }
        bool Header(long offset, int n) => offset >= 0 && n <= file.Length - offset &&
            store.ReadVerified(file.File.OffsetInTorrent + offset, header.AsSpan(0,n)) == n;
        long Number(int offset, int n)
        {
            long value = 0;
            for (int i=0; i<n; i++) value = (value << 8) | header[offset+i];
            return value;
        }
        string Text(long offset, long size)
        {
            if (size <= 0 || size > 2048 || size > file.Length-offset) return "";
            var bytes = new byte[(int)size];
            return store.ReadVerified(file.File.OffsetInTorrent+offset, bytes.AsSpan()) == size
                ? Encoding.UTF8.GetString(bytes).Trim('\0',' ','\r','\n') : "";
        }
        int VintWidth(byte first)
        {
            for (int i=1; i<=8; i++) if ((first & (0x100 >> i)) != 0) return i;
            return 0;
        }
        string Matroska(long pos, long end, int level)
        {
            while (pos < end && remaining-- > 0)
            {
                if (!Header(pos,1)) break;
                int idBytes=VintWidth(header[0]);
                if (idBytes<1 || idBytes>4 || !Header(pos,idBytes+1)) break;
                long id=Number(0,idBytes);
                int n=VintWidth(header[idBytes]);
                if (n==0 || !Header(pos+idBytes,n)) break;
                long mask=(1L << (7*n))-1, size=Number(0,n)&mask;
                pos+=idBytes+n;
                if (size==mask) size=end-pos;
                if (size<0 || size>end-pos) break;
                if (level==2)
                {
                    if (!durationOnly && id==0x7BA9) return Text(pos,size);
                    if (durationOnly && id==0x2AD7B1 && size>0 && size<=8 && Header(pos,(int)size))
                        nanosPerTick=Number(0,(int)size);
                    if (durationOnly && id==0x4489 && (size==4 || size==8) && Header(pos,(int)size))
                    {
                        if (BitConverter.IsLittleEndian) Array.Reverse(header,0,(int)size);
                        ticks=size==4 ? BitConverter.ToSingle(header,0) : BitConverter.ToDouble(header,0);
                    }
                }
                if ((level==0 && id==0x18538067) || (level==1 && id==0x1549A966))
                    return Matroska(pos,pos+size,level+1);
                pos+=size;
            }
            return "";
        }
        string Mp4(long pos, long end, int depth)
        {
            while (end-pos>=8 && remaining-- > 0 && Header(pos,8))
            {
                long size=Number(0,4), type=Number(4,4); int skip=8;
                if (size==1) { if (!Header(pos+8,8)) break; size=Number(0,8); skip=16; }
                if (size==0) size=end-pos;
                if (size<skip || size>end-pos) break;
                if (durationOnly && depth==1 && type==0x6d766864 && size>skip && Header(pos+skip,1))
                {
                    int version=header[0], offset=version==1 ? 20 : 12, width=version==1 ? 8 : 4;
                    if (version<=1 && size-skip>=offset+4+width && Header(pos+skip+offset,4+width))
                    {
                        long scale=Number(0,4), length=Number(4,width);
                        if (scale>0 && length>0 && (width!=4 || length!=uint.MaxValue))
                            milliseconds=1000.0*length/scale;
                    }
                    return "";
                }
                if (!durationOnly && depth==5 && type==0x64617461 && size>=skip+8)
                    return Text(pos+skip+8,size-skip-8);
                // moov / udta / meta (a FullBox) / ilst / ©nam / data
                long[] path={0x6d6f6f76,0x75647461,0x6d657461,0x696c7374,0xa96e616d};
                if (depth<(durationOnly ? 1 : path.Length) && type==path[depth])
                {
                    string title=Mp4(pos+skip+(depth==2?4:0),pos+size,depth+1);
                    if (title.Length>0 || milliseconds>0) return title;
                }
                pos+=size;
            }
            return "";
        }
    }
}
