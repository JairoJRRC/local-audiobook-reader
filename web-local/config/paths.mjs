import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const webRoot=fileURLToPath(new URL('../',import.meta.url));
export const booksRoot=resolve(process.env.READER_LIBRARY_ROOT??resolve(webRoot,'biblioteca/importados'));
export const progressRoot=resolve(process.env.READER_PROGRESS_ROOT??webRoot);
export const pythonPath=process.env.READER_PYTHON??resolve(webRoot,'../.venv-qwen/bin/python');
