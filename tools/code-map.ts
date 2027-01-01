/**
 * npm run map: where things are in the code, without opening files.
 *
 *   npm run map                     every file: its length and what it is for
 *   npm run map -- seal storage     the files about these words (name, purpose or exports), with what they export
 *   npm run map -- --who runBattle  who uses a function, type or constant, found by TypeScript (not by text), and its tests
 *
 * Nothing is stored, so it can't be out of date.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

interface MapEntry {
  file: string;
  lines: number;
  /** The first sentence of the comment the file starts with. */
  about: string;
  exports: { name: string; line: number }[];
}

export function codeMap(root = ROOT): MapEntry[] {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'bot/src', 'tools'], { cwd: root, encoding: 'utf8' }).split('\n');
  return files
    .filter((f) => /\.(tsx?|mjs|css)$/.test(f) && ts.sys.fileExists(join(root, f)))
    .map((file) => {
      const text = readFileSync(join(root, file), 'utf8');
      const comment = /^(?:#!.*\n|\/\/\/.*\n|import .*\n|\s)*(?:\/\*\*?([\s\S]*?)\*\/|\/\/ ?(.*))/.exec(text)?.slice(1).join('') ?? '';
      const words = comment.replace(/^\s*\* ?/gm, ' ').replace(/\s+/g, ' ').trim();
      const about = (/^.*?[.:](?=\s|$)/.exec(words)?.[0] ?? words).slice(0, 160);
      const exports = text.split('\n').flatMap((l, i) => {
        const m = /^export (?:default )?(?:async )?(?:const|let|function|class|interface|type|enum) ([\w$]+)/.exec(l);
        return m ? [{ name: m[1]!, line: i + 1 }] : [];
      });
      return { file, lines: text.split('\n').length, about, exports };
    });
}

/** Every use of a name that some file declares at its top level, as file:line with the line's text. */
export function whoUses(name: string, root = ROOT): { declared: string[]; uses: string[] } {
  const read = (path: string) => {
    const c = ts.parseJsonConfigFileContent(ts.readConfigFile(path, ts.sys.readFile).config, ts.sys, dirname(path));
    return { options: c.options, files: c.fileNames };
  };
  const main = read(join(root, 'tsconfig.json'));
  const files = [...new Set([...main.files, ...read(join(root, 'bot', 'tsconfig.json')).files])];
  const service = ts.createLanguageService({
    getCompilationSettings: () => main.options,
    getScriptFileNames: () => files,
    getScriptVersion: () => '0',
    getScriptSnapshot: (f) => (ts.sys.fileExists(f) ? ts.ScriptSnapshot.fromString(readFileSync(f, 'utf8')) : undefined),
    getCurrentDirectory: () => root,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  });
  const at = (f: string, pos: number) => {
    const before = readFileSync(f, 'utf8').slice(0, pos);
    const line = before.split('\n').length;
    return { where: `${relative(root, f)}:${line}`, text: readFileSync(f, 'utf8').split('\n')[line - 1]!.trim().slice(0, 140) };
  };
  const declared = new Set<string>();
  const uses = new Map<string, string>();
  const declaration = new RegExp(`^(?:export )?(?:default )?(?:async )?(?:const|let|function|class|interface|type|enum) ${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'gm');
  for (const f of files)
    for (const m of readFileSync(f, 'utf8').matchAll(declaration)) {
      const start = m.index + m[0].length - name.length;
      declared.add(at(f, start).where);
      for (const r of service.getReferencesAtPosition(f, start) ?? []) {
        const u = at(r.fileName, r.textSpan.start);
        if (!u.text.startsWith('import ')) uses.set(u.where, u.text);
      }
    }
  for (const d of declared) uses.delete(d);
  return { declared: [...declared], uses: [...uses].map(([where, text]) => `${where}  ${text}`).sort() };
}

function main(args: string[]): void {
  if (args[0] === '--who') {
    for (const name of args.slice(1)) {
      const { declared, uses } = whoUses(name);
      console.log(declared.length ? `${name}: declared in ${declared.join(', ')}; ${uses.length} uses` : `${name}: no top-level declaration with this name`);
      const isTest = (u: string) => /^(bot\/)?tests\//.test(u);
      for (const u of uses.filter((x) => !isTest(x))) console.log(`  ${u}`);
      const tests = [...new Set(uses.filter(isTest).map((u) => u.split(':')[0]))];
      if (tests.length) console.log(`  tests: ${tests.join(' ')}`);
    }
    return;
  }
  const words = args.map((a) => a.toLowerCase());
  const hits = codeMap().filter((e) => words.every((w) => `${e.file} ${e.about} ${e.exports.map((x) => x.name).join(' ')}`.toLowerCase().includes(w)));
  for (const e of hits) {
    console.log(`${e.file} (${e.lines}) ${e.about}`);
    if (words.length && e.exports.length) console.log(`    ${e.exports.map((x) => `${x.name}:${x.line}`).join(' ')}`);
  }
  if (!hits.length) console.log('Nothing with these words: try fewer, or search the text with grep.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
