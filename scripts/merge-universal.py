#!/usr/bin/env python3
"""Join an arm64 and an x64 build of the same Electron app into one universal bundle.

Usage: merge-universal.py <arm64 .app> <x64 .app> <output .app>
Mach-O files that differ are joined with lipo; files present in only one build (such as
v8_context_snapshot.<arch>.bin) are kept; every other file must be identical in both builds.
Used on DevTest, where electron-builder (and so @electron/universal) cannot run.
"""
import filecmp, os, pathlib, shutil, subprocess, sys

arm, x64, out = (pathlib.Path(a) for a in sys.argv[1:4])
MAGIC = {b'\xcf\xfa\xed\xfe', b'\xce\xfa\xed\xfe', b'\xca\xfe\xba\xbe', b'\xca\xfe\xba\xbf'}
if out.exists():
    shutil.rmtree(out)
subprocess.run(['ditto', str(arm), str(out)], check=True)
mismatch, joined = [], 0
for path in sorted(out.rglob('*')):
    if path.is_symlink() or not path.is_file():
        continue
    rel = path.relative_to(out)
    other = x64 / rel
    if not other.exists() or other.is_symlink():
        continue  # arm64-only file
    if filecmp.cmp(path, other, shallow=False):
        continue
    with path.open('rb') as f:
        magic = f.read(4)
    if magic in MAGIC:
        tmp = path.with_name(path.name + '.universal')
        subprocess.run(['lipo', '-create', str(arm / rel), str(other), '-output', str(tmp)], check=True)
        os.chmod(tmp, path.stat().st_mode)
        tmp.replace(path)
        joined += 1
    else:
        mismatch.append(f'differs: {rel}')
for path in sorted(x64.rglob('*')):
    target = out / path.relative_to(x64)
    if target.exists() or target.is_symlink():
        continue
    if path.is_symlink() or path.is_dir():
        mismatch.append(f'x64-only directory or link: {path.relative_to(x64)}')
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target)  # x64-only file
if mismatch:
    sys.exit('Cannot merge:\n' + '\n'.join(mismatch[:40]))
print(f'Universal bundle: {out} ({joined} Mach-O files joined)')
