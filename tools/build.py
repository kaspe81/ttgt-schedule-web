"""Build the installable static shell from an independently pinned public APK."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import struct
import subprocess
import tempfile
import zipfile
import zlib

ROOT = Path(__file__).resolve().parents[1]
FIELDS = ('groups', 'teachers', 'subjects', 'rooms', 'semesters', 'bellProfiles', 'baseSlots')


def canonical(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n').encode()


def export_base(apk, release):
    if apk.stat().st_size != release['size'] or hashlib.sha256(apk.read_bytes()).hexdigest() != release['sha256']:
        raise ValueError('Public APK checksum mismatch')
    with zipfile.ZipFile(apk) as archive:
        info = archive.getinfo('assets/flutter_assets/assets/schedule_seed.json')
        if not 0 < info.file_size < 12_000_000:
            raise ValueError('Unexpected seed size')
        seed = json.loads(archive.read(info))
    if seed['formatVersion'] != 1:
        raise ValueError('Unsupported seed version')
    fields = {field: seed[field] for field in FIELDS}
    version = 'sha256:' + hashlib.sha256(canonical(fields)).hexdigest()
    if version != release['baseVersion']:
        raise ValueError('Seed must match the published server base')
    # Only the seven schedule fields already shipped in the public APK.
    # No aliases, tokens, diagnostics, or user preferences are exported.
    return dict(formatVersion=1, baseVersion=version, **fields)


def png_icon(size):
    # Calendar icon; supersampling for smooth edges without external libraries.
    def inside(x, y, l, t, r, b, rad):
        if not l <= x <= r or not t <= y <= b:
            return False
        xx = max(l+rad, min(r-rad, x))
        yy = max(t+rad, min(b-rad, y))
        return (x-xx)**2 + (y-yy)**2 <= rad**2

    def pixel(x, y):
        bg, lavender, muted = (37,33,46), (189,163,251), (105,88,132)
        if inside(x,y,21,27,79,80,10) and not inside(x,y,25,31,75,76,6):
            return lavender
        if inside(x,y,22,38,78,42,1) or inside(x,y,32.5,20,37.5,34,2.5) or inside(x,y,62.5,20,67.5,34,2.5):
            return lavender
        for i in range(3):
            for j in range(3):
                if inside(x,y,32+i*14,47+j*10,40+i*14,54+j*10,2):
                    return lavender if i==j==1 else muted
        return bg

    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            samples = [pixel((x+dx)*100/size,(y+dy)*100/size) for dx in (.25,.75) for dy in (.25,.75)]
            raw.extend(sum(p[i] for p in samples)//4 for i in range(3))
    def chunk(name, data):
        return struct.pack('>I',len(data))+name+data+struct.pack('>I',zlib.crc32(name+data)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',size,size,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,9))+chunk(b'IEND',b'')


def main():
    release = json.loads((ROOT/'tools/release.json').read_text())
    with tempfile.TemporaryDirectory() as tmp:
        apk = Path(os.environ.get('TTGT_PUBLIC_APK', str(Path(tmp)/'source.apk')))
        if 'TTGT_PUBLIC_APK' not in os.environ:
            subprocess.run(['curl','--fail','--location','--silent','--show-error',
                            '--proto','=https','--proto-redir','=https','--max-time','180',
                            '--max-filesize',str(release['size']),'--output',str(apk),release['url']], check=True)
        base = export_base(apk, release)
    dist = ROOT/'dist'
    if dist.exists():
        shutil.rmtree(dist)
    shutil.copytree(ROOT/'public',dist)
    (dist/'data').mkdir()
    (dist/'data/base.json').write_bytes(canonical(base))
    for size in (180,192,512):
        (dist/f'icon-{size}.png').write_bytes(png_icon(size))
    cache_version = os.environ.get('GITHUB_SHA', 'local') + '-' + release['sha256'][:12]
    sw = dist/'sw.js'
    sw.write_text(sw.read_text().replace('__CACHE_VERSION__', cache_version))
    (dist/'.nojekyll').touch()
    print('Verified base:', base['baseVersion'], 'groups:', len(base['groups']),
          'teachers:', len(base['teachers']), 'slots:', len(base['baseSlots']))


if __name__ == '__main__':
    main()
