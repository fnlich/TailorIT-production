// v391 AUTO (SP v391 PLAN X-b): @tailorit/shared/extension, the extension's contract files outside the hash-pinned
// autofill folder: the automatic job adds' route (./report.ts) and the posting addresses TailorIT reads (./postings.ts,
// its generated list ./posting-patterns.ts). The extension copies this folder byte for byte with its record
// (packages/shared/contract/extension/v1/contract.json: npm run contract:pull in the extension).
export * from './report';
export * from './postings';
export * from './posting-patterns';
