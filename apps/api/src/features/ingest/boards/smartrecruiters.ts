import { boardUrlOf, SMARTRECRUITERS_BOARD, SMARTRECRUITERS_POSTING_ID, SMARTRECRUITERS_UUID, smartRecruitersCompany, smartRecruitersLinkOf } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { readSmartRecruitersPosting, smartRecruitersAdapter, smartRecruitersPostingUrl } from '../adapters/smartrecruiters';
import { configString } from './read-json';
import type { ApiBoardDescriptor } from './types';

// v38 ATS-C: SmartRecruiters' API part (its shared part: @tailorit/shared/sourcing SMARTRECRUITERS_BOARD). v391 SR (SP
// v391 PLAN K-sr): a source kind that runs (a company's list, then each new job's details) and a link's read, both
// through the Posting API (adapters/smartrecruiters.ts), never a page: its job pages, its one-click application included,
// are never asked. Every link form is read (a one-click application by its publication's uuid, which the API answers as
// its number does); the posting is kept by its number under its company's source.

/**
 * v391 SR (SP v391 PLAN K-sr, R0, R-l): a SmartRecruiters source's recorded terms note (job_sources.terms_note, at most
 * 1,000 characters; migration 0079 writes it on the sources made before).
 */
export const SMARTRECRUITERS_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to read SmartRecruiters companies and job links through its Posting API. ' +
  "Checked that day: GET api.smartrecruiters.com/v1/companies/<company>/postings (a company's list, 100 a page) and " +
  '/postings/<id> (one job, its text and pay) answer keyless JSON. Its robots.txt disallows other bots; the owner made ' +
  'these two API paths a named exception ("Allow these 3 APIs only"; "api job description fetch, api job list fetch ' +
  'first"): they are read without robots.txt, and no job page on jobs.smartrecruiters.com is read. Conditions: GET only, ' +
  'one request at a time to SmartRecruiters (its lane), with the bot user agent (BOT_USER_AGENT), no cookies sent back; ' +
  'a run lists at most SMARTRECRUITERS_LIST_MAX jobs and reads at most SMARTRECRUITERS_READS_PER_RUN jobs; a 401, a 403 ' +
  "or a bot check stops the reads; a job's creator is never read or stored.";

export const SMARTRECRUITERS: ApiBoardDescriptor<'smartrecruiters'> = {
  board: SMARTRECRUITERS_BOARD,
  adapter: smartRecruitersAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: SMARTRECRUITERS_TERMS_NOTE },
  transferKeys: ['company'], // v391 SR: a running kind's sources travel in a sources file
  importable: true, // v391 SR: an admin import's link finds its company
  posting: {
    // A stored link: its source's company, its posting's number (a uuid too), its job's own link.
    refOf: ({ source, sourceJobId, jobUrl }) => {
      const company = smartRecruitersCompany(configString(source.config, 'company'));
      const id = SMARTRECRUITERS_POSTING_ID.test(sourceJobId) || SMARTRECRUITERS_UUID.test(sourceJobId) ? sourceJobId : null;
      return company && id ? { kind: 'smartrecruiters', board: company, externalId: id, region: 'global', page: jobUrl } : null;
    },
    // Every form (the link reader's: a number, or a one-click, referral or clean link's uuid); its page is its clean link.
    refOfLink: (read) => {
      const url = boardUrlOf(read.url);
      const own = url ? smartRecruitersLinkOf(url) : null;
      return read.board ? { kind: 'smartrecruiters', board: read.board, externalId: read.externalId, region: 'global', page: own?.clean ?? read.url } : null;
    },
    // The posting's own API resource (the re-check's hold check: SmartRecruiters' lane).
    apiUrl: (ref) => smartRecruitersPostingUrl(ref.board, ref.externalId),
    read: async (http, ref, options) => {
      const read = await readSmartRecruitersPosting(http, { company: ref.board, id: ref.externalId, link: ref.page }, { companyName: str(options.config?.companyName), signal: options.signal });
      return read.found ? { found: true, raw: read.raw, company: read.company } : { found: false };
    },
  },
};
