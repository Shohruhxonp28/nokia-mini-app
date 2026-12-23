// Runs a compiled Java test class (static void main()) in the JS VM under Node.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip } from '../public/js/vm/zip.js';
import { JVM } from '../public/js/vm/jvm.js';
import { langNatives } from '../public/js/vm/natives-lang.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const rt = await readZip(readFileSync(join(root, 'public/rt.jar')));
const dir = process.argv[2] || join(root, 'tests/java/out');
const main = process.argv[3] || 'VMTest';
const local = new Map();
for (const f of readdirSync(dir)) if (f.endsWith('.class')) local.set(f.slice(0, -6), readFileSync(join(dir, f)));

let failed = 0;
const vm = new JVM({
  findClassBytes: n => rt.get(n + '.class') || local.get(n) || null,
  log: (s, err) => { if (s.startsWith('FAIL')) failed++; (err ? console.error : console.log)(s); },
});
vm.registerNatives(langNatives(vm, { getResource: () => null, properties: {}, exit: () => {}, log: (s, e) => vm.log(s, e) }));
vm.init();
const t = vm.newThread('main');
const cls = vm.loadClass(main);
vm.startThread(t, cls.methods.get('main()V'), [], cls);
const timer = setInterval(() => {
  if (t.state === 'dead') {
    clearInterval(timer);
    console.log(failed ? `${failed} FAILED` : 'all passed');
    process.exit(failed ? 1 : 0);
  }
}, 20);
