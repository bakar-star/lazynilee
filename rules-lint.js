#!/usr/bin/env node
/*
 * Offline linter for rules/firestore.rules.
 *
 * The Firebase CLI compiles rules with the Firestore emulator (Java), so a
 * plain `firebase deploy` is the only real check for most people. This linter
 * catches the syntax class of mistakes offline — notably the one that broke a
 * deploy once: JavaScript habits that Firestore rules do not have, such as an
 * anonymous `function (m) { … }` inside an expression, `for` loops,
 * `members.map(...)`, `%`, `++`, arrow functions or `?.`.
 *
 * It is not a type checker. It checks structure, statements, delimiters and the
 * method/operator vocabulary.
 *
 *   node rules-lint.js [path]
 */
const fs = require('fs');

const file = process.argv[2] || 'rules/firestore.rules';
const raw = fs.readFileSync(file, 'utf8');

const errs = [];
const lineOf = idx => raw.slice(0, idx).split('\n').length;
const err = (idx, msg) => errs.push(`${lineOf(idx)}: ${msg}`);

/* ---- tokenizer ---------------------------------------------------------- */
const TOK = [];
{
  let i = 0;
  const push = (t, v, at) => TOK.push({ t, v, at });
  while (i < raw.length) {
    const c = raw[i];
    if (c === '\n' || c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && raw[i + 1] === '/') { while (i < raw.length && raw[i] !== '\n') i++; continue; }
    if (c === '/' && raw[i + 1] === '*') {
      const end = raw.indexOf('*/', i + 2);
      if (end < 0) { err(i, 'unterminated /* comment'); break; }
      i = end + 2; continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < raw.length && raw[j] !== c) { if (raw[j] === '\\') j++; j++; }
      if (j >= raw.length) { err(i, 'unterminated string'); break; }
      push('str', raw.slice(i, j + 1), i); i = j + 1; continue;
    }
    if (/[0-9]/.test(c)) { let j = i; while (j < raw.length && /[0-9.]/.test(raw[j])) j++; push('num', raw.slice(i, j), i); i = j; continue; }
    if (c === '/') { // path literal, e.g. /databases/{database}/documents/x/$(request.auth.uid)
      let j = i, depth = 0;
      while (j < raw.length) {
        const ch = raw[j];
        if (ch === '(') { depth++; j++; continue; }
        if (ch === ')') { if (depth === 0) break; depth--; j++; continue; }
        if (depth === 0 && !/[\/A-Za-z0-9_{}$]/.test(ch)) break;
        j++;
      }
      if (j === i) j = i + 1;
      push('path', raw.slice(i, j), i); i = j; continue;
    }
    // only TLDs are dotted keywords; a real dot stays an operator
    const tld = ['cloud.firestore', 'firebaseio.com', 'googleapis.com'].find(x => raw.startsWith(x, i));
    if (tld) { push('id', tld, i); i += tld.length; continue; }
    if (/[A-Za-z_$]/.test(c)) { let j = i; while (j < raw.length && /[A-Za-z0-9_$]/.test(raw[j])) j++; push('id', raw.slice(i, j), i); i = j; continue; }
    const two = raw.slice(i, i + 2);
    if (['&&', '||', '==', '!=', '<=', '>=', '=>', '++', '--', '?.', '??'].includes(two)) { push('op', two, i); i += 2; continue; }
    if ('(){}[];,.:?!<>+-*/%='.includes(c)) { push('op', c, i); i++; continue; }
    err(i, `unexpected character ${JSON.stringify(c)}`);
    i++;
  }
}

/* ---- vocabulary --------------------------------------------------------- */
const RESERVED = new Set(['match', 'allow', 'if', 'function', 'return', 'let', 'true', 'false', 'null', 'in', 'read', 'write', 'get', 'list', 'create', 'update', 'delete', 'service', 'cloud', 'rules_version']);
const VERBS = new Set(['read', 'write', 'get', 'list', 'create', 'update', 'delete']);
// Methods that exist on the rules data types we use (Map, MapDiff, Set, List, String, Timestamp, Path).
const METHODS = new Set(['size', 'keys', 'values', 'hasOnly', 'hasAny', 'hasAll', 'diff', 'affectedKeys', 'addedKeys', 'removedKeys', 'unchangedKeys', 'get', 'toMillis', 'matches', 'split', 'lower', 'upper', 'trim', 'concat', 'join', 'toSet']);
// Function calls allowed inside expressions (built-ins + helpers declared in the file).
const BUILTINS = new Set(['debug', 'exists', 'existsAfter', 'get', 'getAfter', 'duration', 'timestamp', 'int', 'float', 'string', 'bool', 'list', 'map', 'set', 'path', 'math', 'hashing', 'latlng']);
const declared = new Set([...raw.matchAll(/^\s*function\s+([A-Za-z_][\w]*)\s*\(/gm)].map(m => m[1]));

/* ---- walk -------------------------------------------------------------- */
let p = 0;
const peek = (o = 0) => TOK[p + o] || { t: 'eof', v: '', at: raw.length };
const eat = v => { if(peek().v === v){ p++; return true; } return false; };
const expect = v => { if(!eat(v)) err(peek().at, `expected ${JSON.stringify(v)} but found ${JSON.stringify(peek().v)}`); };

function parseExpr(stopAt) {
  // Walks an expression, checking operand/operator order and the API vocabulary.
  let depth = 0, prev = null, expectOperand = true;
  const start = p;
  while(p < TOK.length) {
    const tk = peek();
    if(tk.t === 'eof') break;
    if(depth === 0 && stopAt.includes(tk.v)) break;
    if(tk.v === '(' || tk.v === '[') depth++;
    if(tk.v === ')' || tk.v === ']') { depth--; if(depth < 0) { err(tk.at, 'unbalanced ' + tk.v); return; } }
    if(tk.v === 'function') err(tk.at, 'anonymous `function` is not supported in Firestore rules (no callbacks/lambdas)');
    if(tk.v === 'for' || tk.v === 'while') err(tk.at, 'loops are not supported in Firestore rules');
    if(['=>', '++', '--', '?.', '??'].includes(tk.v)) err(tk.at, `unsupported operator ${tk.v}`);
    if(tk.v === '%') err(tk.at, 'unsupported operator % (use math.* helpers)');
    if(tk.t === 'id' && peek(1).v === '(' && prev && prev.v === '.' && !METHODS.has(tk.v))
      err(tk.at, `method .${tk.v}() is not part of the rules API`);
    if(tk.t === 'id' && peek(1).v === '(' && !(prev && prev.v === '.') && !declared.has(tk.v) && !BUILTINS.has(tk.v))
      err(tk.at, `unknown function ${tk.v}()`);
    // a `(` directly after a value is an argument list or an index, not a new operand
    const prevWasValue = prev && (prev.t === 'str' || prev.t === 'num' || prev.t === 'path' ||
      (prev.t === 'id' && !['in', 'is'].includes(prev.v)) || prev.v === ')' || prev.v === ']');
    // operand/operator ordering
    const value = tk.t === 'str' || tk.t === 'num' || tk.t === 'path' || (tk.t === 'id' && !['in', 'is'].includes(tk.v));
    if(tk.v === ')' || tk.v === ']') {
      // closes a call/index/paren, and counts as a value
      expectOperand = false;
    } else if(tk.v === '(' || tk.v === '[') {
      // an argument list / index after a value behaves like an operator;
      // otherwise it opens a grouped expression that needs a value
      if(prevWasValue){
        if(expectOperand) err(tk.at, `unexpected ${tk.v} where a value was expected`);
        expectOperand = true;
      } else {
        if(!expectOperand) err(tk.at, `unexpected ${tk.v} — an operator was expected`);
        expectOperand = true;
      }
    } else if(tk.v === '!' || tk.v === '-') {
      // unary: keeps wanting a value
      expectOperand = true;
    } else if(value) {
      if(!expectOperand) err(tk.at, `unexpected ${JSON.stringify(tk.v)} — an operator was expected`);
      expectOperand = false;
    } else {
      if(expectOperand) err(tk.at, `operator ${tk.v} where a value was expected`);
      expectOperand = true;
    }
    prev = tk; p++;
  }
  if(p === start) err(peek().at, 'empty expression');
  if(expectOperand && p > start) err(peek().at, 'expression ends where a value was expected');
}

function parseBlock(closeOn) {
  while(p < TOK.length) {
    const tk = peek();
    if(tk.t === 'eof') break;
    if(tk.v === closeOn) { p++; return; }
    if(tk.v === 'function') {
      p++;
      if(peek().t !== 'id') err(tk.at, 'function needs a name');
      else p++;
      expect('(');
      while(peek().v !== ')' && peek().t !== 'eof') { if(peek().t !== 'id') err(peek().at, 'bad parameter'); p++; eat(','); }
      expect(')');
      expect('{');
      parseBlock('}');
      continue;
    }
    if(tk.v === 'match') {
      p++;
      if(peek().t !== 'path') err(tk.at, 'match needs a path');
      else p++;
      expect('{');
      parseBlock('}');
      continue;
    }
    if(tk.v === 'allow') {
      p++;
      let verbs = 0;
      while(peek().t === 'id' && VERBS.has(peek().v)) { verbs++; p++; if(!eat(',')) break; }
      if(!verbs) err(tk.at, 'allow needs at least one verb (read/write/get/list/create/update/delete)');
      if(!eat(':')) err(peek().at, 'allow needs a colon');
      if(!eat('if')) err(peek().at, 'allow needs `if`');
      if(peek().v === '{') { /* allow if (cond) { ... } is not a thing, but tolerate braces */ }
      parseExpr([';']);
      if(!eat(';')) err(peek().at, 'allow statement must end with ;');
      continue;
    }
    if(tk.v === 'return' || tk.v === 'let') {
      p++;
      parseExpr([';']);
      if(!eat(';')) err(peek().at, `\`${tk.v}\` statement must end with ;`);
      continue;
    }
    if(tk.v === 'rules_version' || tk.v === 'service') { p++; continue; }
    if(tk.v === '{' || tk.v === '}') { p++; continue; }
    err(tk.at, `unexpected ${JSON.stringify(tk.v)} in a rules block`);
    p++;
  }
  if(closeOn) err(peek().at, `missing closing ${closeOn}`);
}

function parseTop() {
  while(p < TOK.length) {
    const tk = peek();
    if(tk.t === 'eof') return;
    if(tk.v === 'rules_version') { while(p < TOK.length && peek().v !== ';') p++; eat(';'); continue; }
    if(tk.v === 'service') { p++; if(peek().t === 'id') p++; if(eat('{')) { parseTop(); } continue; }
    if(tk.v === 'match') {
      p++;
      if(peek().t !== 'path') err(tk.at, 'match needs a path');
      else p++;
      expect('{');
      parseBlock('}');
      continue;
    }
    if(tk.v === '{' || tk.v === '}') { p++; continue; }
    err(tk.at, `unexpected ${JSON.stringify(tk.v)} at the top level`);
    p++;
  }
}

parseTop();
if(p < TOK.length) err(peek().at, 'trailing tokens after the last block');

/* ---- extra structural checks ------------------------------------------- */
const opens = TOK.filter(t => t.v === '(' || t.v === '[' || t.v === '{').length;
const closes = TOK.filter(t => t.v === ')' || t.v === ']' || t.v === '}').length;
if(opens !== closes) errs.push(`unbalanced delimiters: ${opens} opening vs ${closes} closing`);

// Every `function` keyword must be followed by a name (declaration only).
TOK.forEach((tk, i) => {
  if(tk.v === 'function' && TOK[i + 1] && TOK[i + 1].t !== 'id') err(tk.at, '`function` must be followed by a name (declarations only)');
});

// Rules functions may only be declared inside a match block; flag a stray brace
// balance reported by the compiler as "Unexpected '}'" by checking match blocks.
const matchCount = TOK.filter(t => t.v === 'match').length;
if(!matchCount) errs.push('no match blocks found');

/* ---- report ------------------------------------------------------------ */
if(errs.length) {
  console.error(`✗ ${file}: ${errs.length} problem(s)`);
  errs.slice(0, 40).forEach(e => console.error('  ' + e));
  process.exit(1);
}
console.log(`✓ ${file}: structure OK (${TOK.length} tokens, ${declared.size} helper functions, ${matchCount} match blocks)`);
console.log(`  note: this is a syntax/structure check; \`firebase deploy --only firestore:rules\` is still the source of truth.`);
