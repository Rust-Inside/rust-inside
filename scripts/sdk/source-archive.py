"""Make reproducible source or executable tarballs for release."""
import gzip
from pathlib import Path
import sys
import tarfile

root = Path(sys.argv[1])
with open(sys.argv[2], "wb") as output, gzip.GzipFile(filename="", fileobj=output, mode="wb", mtime=0) as compressed:
    with tarfile.open(fileobj=compressed, mode="w") as archive:
        for path in sorted(root.rglob("*")):
            if path.is_symlink():
                raise ValueError(f"Unexpected symlink in release package: {path}")
            if path.is_file():
                entry = archive.gettarinfo(str(path), str(path.relative_to(root)))
                entry.uid = entry.gid = entry.mtime = 0
                entry.uname = entry.gname = ""
                entry.mode = 0o755 if entry.mode & 0o111 else 0o644
                with path.open("rb") as contents:
                    archive.addfile(entry, contents)
