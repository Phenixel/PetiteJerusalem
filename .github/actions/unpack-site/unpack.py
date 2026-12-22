"""Puts the dist folder of an archive in a folder, or refuses the archive.

    python3 -I unpack.py <site.tgz> <workspace>

The archive comes from a job that runs code nobody reviewed, and the workspace
holds what the next steps run beside the credentials. So everything is checked
before anything is written: only dist, only folders and plain files, no link,
no path that leaves. The build packs nothing else, so an archive that holds
anything else was tampered with: it is refused, not sorted.

The files are written in an empty folder first, then dist is moved in one go,
and never over an existing one.
"""

import os
import shutil
import sys
import tarfile
import tempfile


class Refused(Exception):
    pass


def check(members):
    seen = {}
    for member in members:
        name = member.name
        parts = name.split("/")
        if parts[0] != "dist" or any(part in ("", ".", "..") for part in parts):
            raise Refused(f"{name!r} is not in dist")
        if not (member.isdir() or member.isreg()):
            raise Refused(f"{name!r} is a link or a special file")
        if name in seen:
            raise Refused(f"{name!r} is there twice")
        seen[name] = member
    if "dist" not in seen or not seen["dist"].isdir():
        raise Refused("no dist folder")


def write(archive, members, folder):
    for member in members:
        path = os.path.join(folder, member.name)
        if member.isdir():
            os.makedirs(path, exist_ok=True)
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        # "x": never over a file that is there. Owner, rights and dates of the
        # archive are left out.
        with archive.extractfile(member) as source, open(path, "xb") as target:
            shutil.copyfileobj(source, target)


def unpack(archive_path, workspace):
    target = os.path.join(workspace, "dist")
    if os.path.lexists(target):
        raise Refused("the workspace already has a dist")
    if os.path.islink(archive_path) or not os.path.isfile(archive_path):
        raise Refused("the archive is missing, or is not a file")
    folder = tempfile.mkdtemp(prefix="site-", dir=os.path.dirname(archive_path))
    try:
        with tarfile.open(archive_path, "r:gz") as archive:
            members = archive.getmembers()
            check(members)
            write(archive, members, folder)
        shutil.move(os.path.join(folder, "dist"), target)
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    return sum(member.isreg() for member in members)


if __name__ == "__main__":
    try:
        count = unpack(sys.argv[1], sys.argv[2])
    except (Refused, tarfile.TarError, EOFError, OSError, ValueError) as error:
        sys.exit(f"::error::Site archive refused: {error}")
    print(f"dist: {count} files.")
