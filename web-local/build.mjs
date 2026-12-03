import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
await mkdir('dist',{recursive:true});
await build({entryPoints:['frontend/main.ts'],outfile:'dist/app.js',bundle:true,minify:true,target:'safari16',tsconfigRaw:{compilerOptions:{experimentalDecorators:true}}});
for(const name of ['index.html','styles.css']) await copyFile('frontend/'+name,'dist/'+name);
