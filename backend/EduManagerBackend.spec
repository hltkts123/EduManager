# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path
from PyInstaller.utils.hooks import collect_data_files, collect_submodules, copy_metadata

BACKEND_DIR = Path(SPECPATH).resolve()
REPO_DIR = BACKEND_DIR.parent

hiddenimports = ['email_validator']
hiddenimports += collect_submodules('app')
hiddenimports += collect_submodules('uvicorn')
hiddenimports += collect_submodules('alembic')
try:
    hiddenimports += collect_submodules('opentelemetry')
except Exception:
    pass

alembic_datas = []
alembic_root = BACKEND_DIR / 'alembic'
if alembic_root.is_dir():
    for file_path in alembic_root.rglob('*'):
        if not file_path.is_file():
            continue
        if '__pycache__' in file_path.parts or file_path.suffix == '.pyc':
            continue
        rel_parent = file_path.relative_to(BACKEND_DIR).parent
        alembic_datas.append((str(file_path), str(rel_parent)))

extra_datas = [
    (str(BACKEND_DIR / 'alembic.ini'), '.'),
    *alembic_datas,
    *collect_data_files('tzdata'),
]
version_json = REPO_DIR / 'version.json'
if version_json.is_file():
    extra_datas.append((str(version_json), '.'))
try:
    extra_datas += copy_metadata('opentelemetry-api')
except Exception:
    pass


a = Analysis(
    [str(BACKEND_DIR / 'desktop_entry.py')],
    pathex=[str(BACKEND_DIR)],
    binaries=[],
    datas=extra_datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'redis',
        'psycopg2',
        'psycopg2_binary',
        'numpy',
        'pandas',
        'matplotlib',
        'scipy',
        'tkinter',
        'pytest',
        'watchfiles',
        'uvloop',
        'httptools',
        'PIL',
        'Pillow',
        'psutil',
        'setuptools',
        'websockets',
        'yaml',
        'unittest',
        'pdb',
    ],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='EduManagerBackend',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name='EduManagerBackend',
)
