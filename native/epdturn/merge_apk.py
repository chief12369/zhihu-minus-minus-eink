import hashlib
import os
import sys
import zipfile

# usage: merge_apk.py <base_apk> <patched_apk> <bundle_file> <out_apk>
base, patched, bundle, out = sys.argv[1:5]
pz = zipfile.ZipFile(patched)
override = {
    'AndroidManifest.xml': pz.read('AndroidManifest.xml'),
    'classes.dex': pz.read('classes.dex'),
    'classes2.dex': pz.read('classes2.dex'),
    'assets/index.android.bundle': open(bundle, 'rb').read(),
}
bz = zipfile.ZipFile(base)
with zipfile.ZipFile(out, 'w') as zo:
    for info in bz.infolist():
        data = override.get(info.filename, bz.read(info.filename))
        ni = zipfile.ZipInfo(info.filename, date_time=info.date_time)
        ni.compress_type = info.compress_type
        ni.external_attr = info.external_attr
        zo.writestr(ni, data)
print('merged', out, os.path.getsize(out))
print('dex sha256', hashlib.sha256(override['classes.dex']).hexdigest())
print('bundle sha256', hashlib.sha256(override['assets/index.android.bundle']).hexdigest())
