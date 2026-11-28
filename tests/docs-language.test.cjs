'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');const s=fs.readFileSync('docs/SRS.md','utf8');assert.match(s,/HTML_DBMS\/5/);assert.match(s,/16384/);assert.match(s,/словар/);console.log('N3 DOCS PASS');
