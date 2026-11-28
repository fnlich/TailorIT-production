import { CAREERPLUG_BOARD, careerplugCompany } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { careerplugAdapter, careerplugApplicationUrl, readCareerplugList, readCareerplugPosting, type CareerplugList } from '../adapters/careerplug';
import { readSharedFeed } from './feed-cache';
import { configString } from './read-json';
import type { ApiBoardDescriptor } from './types';

// v39 ATS: CareerPlug's API part (its shared part: @tailorit/shared/sourcing CAREERPLUG_BOARD). A run reads the company's
// list and each job's page (adapters/careerplug.ts); a link to a posting (<company>.careerplug.com/jobs/<id>[/apps/new])
// is read as its run reads it: the posting's page and its JobPosting, a new kind of read. Gone: a 404 or 410, or
// CareerPlug's redirect to its search once the company's list answered without the posting.
// v39 FIX-P (REVIEW39-beh M3): that list is read through the read's feed cache (readSharedFeed, keyed
// `careerplug:<company>`), as Bullhorn's app.json and Workable's account list are: closed links of one company (an
// import, the queue) read it once, never once per link; a posting a kept list lacks is read again fresh once
// (board-link.ts, v38 FIX-C).

/** v39 ATS (SP v39 PLAN "P", A5's rule): a CareerPlug source's recorded terms note (at most 1,000 characters). */
export const CAREERPLUG_TERMS_NOTE =
  "2026-11-27: the owner asked TailorIT to read CareerPlug boards. Checked that day: a company's list " +
  '(<company>.careerplug.com/jobs, one schema.org ItemList) and each posting\'s page (/jobs/<id>/apps/new, one schema.org ' +
  'JobPosting) are the public pages of its careers site; robots.txt allows them (it disallows /apps/, /j/, /manage/ and ' +
  "the like from the path's start); an unknown or closed posting answers a redirect to CareerPlug's search, never " +
  'followed. Conditions: one request at a time to CareerPlug, with the bot user agent (BOT_USER_AGENT); the application ' +
  'form is never read or kept, and no cookie is sent back.';

/** A posting's id: CareerPlug's job number. */
const JOB_ID = /^\d{1,15}$/;

export const CAREERPLUG: ApiBoardDescriptor<'careerplug'> = {
  board: CAREERPLUG_BOARD,
  adapter: careerplugAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: CAREERPLUG_TERMS_NOTE },
  transferKeys: ['company'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId }) => {
      const company = careerplugCompany(configString(source.config, 'company'));
      return company && JOB_ID.test(sourceJobId) ? { kind: 'careerplug', board: company, externalId: sourceJobId, region: 'global' } : null;
    },
    refOfLink: (read) => {
      const company = careerplugCompany(read.board ?? '');
      return company && JOB_ID.test(read.externalId) ? { kind: 'careerplug', board: company, externalId: read.externalId, region: 'global' } : null;
    },
    apiUrl: (ref) => careerplugApplicationUrl(ref.board, ref.externalId),
    // Named by the source's companyName, else by the posting's employer.
    read: async (http, ref, options) => {
      const listOf = () => readSharedFeed<CareerplugList>(options, `careerplug:${ref.board}`, (signal) => readCareerplugList(http, ref.board, null, signal)); // v39 FIX-P (beh-M3)
      const read = await readCareerplugPosting(http, ref.board, ref.externalId, { companyName: str(options.config?.companyName), signal: options.signal, listOf });
      if (read.found) return { found: true, raw: read.raw, company: read.company };
      if (!('unreadable' in read)) return { found: false };
      return read.noBoard ? { found: false, unreadable: read.unreadable, noBoard: true } : { found: false, unreadable: read.unreadable }; // v39 FIX-P (D3, D4)
    },
  },
};
