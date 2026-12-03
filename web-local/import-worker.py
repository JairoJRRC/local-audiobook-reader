"""Preserve the entry point for a server started before the source move."""
import os
from pathlib import Path
import sys

if __name__ == '__main__':
    worker = Path(__file__).resolve().parent / 'workers' / 'import-worker.py'
    os.execv(sys.executable, [sys.executable, '-u', str(worker), *sys.argv[1:]])
