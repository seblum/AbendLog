"""Build the reproducible, service-owned Lambda ZIP. Requires only Python."""

from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_STORED, ZipFile, ZipInfo

api = Path(__file__).resolve().parents[1] / "api"
target = api / "dist" / "abendlog-api.zip"
target.parent.mkdir(exist_ok=True)
with NamedTemporaryFile(dir=target.parent, delete=False) as handle:
    temporary = Path(handle.name)
try:
    with ZipFile(temporary, "w", compression=ZIP_STORED) as archive:
        for name in ("handler.py", "model.py"):
            info = ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, (api / name).read_bytes())
    temporary.replace(target)
finally:
    temporary.unlink(missing_ok=True)
print(f"{sha256(target.read_bytes()).hexdigest()}  api/dist/{target.name}")
