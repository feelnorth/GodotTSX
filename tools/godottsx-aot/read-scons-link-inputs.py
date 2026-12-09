"""Read SCons' actual dependency record for one locally built shipping library."""
import json
import os
import pickle
import sys

from SCons import dblite


def main(database_path, artifact_path):
    db = dblite.open(database_path, "r")
    try:
        directory, filename = os.path.split(os.path.abspath(artifact_path))
        entries = pickle.loads(db[os.path.normcase(directory)])
        entry = entries[filename]
        paths = entry.binfo.bsources
        signatures = entry.binfo.bsourcesigs
        if not paths or len(paths) != len(signatures):
            raise ValueError("shipping link is missing object signatures")
        print(json.dumps({
            "artifactSignature": entry.ninfo.csig,
            "objects": [
                {"path": str(path), "signature": sig.csig}
                for path, sig in zip(paths, signatures)
            ],
        }))
    finally:
        db.close()


if __name__ == "__main__":
    main(*sys.argv[1:])
