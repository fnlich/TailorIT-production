import { z } from 'zod';
import { BOARD_CONFIG_KEYS, type BoardDescriptor } from './types';

// v38 FRAME: defineBoard, the shared board descriptor's base (as the API's defineAdapter is an adapter's): it checks a
// descriptor is sound when its module loads, and fills the defaults. A descriptor that is not sound throws, so a slip
// fails every test at once.

/** A kind's name (job_source_kinds' check: kinds.ts JOB_SOURCE_KIND_PATTERN). */
const KIND = /^[a-z][a-z0-9_]{1,39}$/;
/** A platforms key (platforms' check). */
const PLATFORM = /^[a-z][a-z0-9]{1,39}$/;
/** A lane's crawl_hosts row (HostIdSchema reads it as a host name: `<platform>.lane`). */
const LANE_KEY = /^[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?\.lane$/;

/** v391 ROBOTS: an API endpoint's path pattern starts at the path's start with a written segment (`^/v1/`, `^/xml$`). */
const API_PATH_START = /^\^\/[A-Za-z0-9_-]/;
/** v391 ROBOTS: an API endpoint's required query parameter, `<name>=<value>`. */
const API_QUERY = /^[A-Za-z0-9_.-]+=[^&=\s]+$/;

/** The stored config's common keys beside a kind's own: the employer's name and Add job's mark. */
export const BOARD_CONFIG_COMMON = { companyName: z.string().optional(), addedBy: z.string().optional() } as const;

/** Whether a host pattern reads the same in JavaScript and PostgreSQL (the subset both share; see BoardDescriptor.hosts). */
export function isPortableHostPattern(pattern: string): boolean {
  if (pattern.includes("'") || /\\(?![.\-dw/])/.test(pattern)) return false;
  if (/\(\?<[=!]/.test(pattern) || /\(\?<[a-z]/i.test(pattern)) return false; // no lookbehind, no named group
  if (/\((?!\?)/.test(pattern)) return false; // only non-capturing groups
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

/** Defines one board kind's shared part (see types.ts). Throws for a definition that is not sound. */
export function defineBoard<const K extends string>(spec: BoardDescriptor<K>): BoardDescriptor<K> {
  const where = `The ${spec.kind} board`;
  if (!KIND.test(spec.kind)) throw new Error(`${where}: "${spec.kind}" is no kind name.`);
  if (!spec.label.trim()) throw new Error(`${where} needs a label.`);
  if (!PLATFORM.test(spec.platform) && spec.platform !== 'site') throw new Error(`${where}: "${spec.platform}" is no platforms key.`);
  if (!(BOARD_CONFIG_KEYS as readonly string[]).includes(spec.configKey)) {
    throw new Error(`${where}: its config key "${spec.configKey}" is none migration 0028's index reads (${BOARD_CONFIG_KEYS.join(', ')}).`);
  }
  if (spec.hosts !== null && !isPortableHostPattern(spec.hosts)) throw new Error(`${where}: its hosts pattern is not portable.`);
  if (spec.hosts !== null && !spec.hosts.endsWith('$')) throw new Error(`${where}: its hosts pattern is not anchored at its end.`); // v391 ROBOTS
  if (spec.lane) {
    if (!LANE_KEY.test(spec.lane.key)) throw new Error(`${where}: its lane key "${spec.lane.key}" is not <platform>.lane.`);
    const hosts = spec.lane.hosts ?? spec.hosts;
    if (!hosts || !isPortableHostPattern(hosts)) throw new Error(`${where}: its lane needs a portable hosts pattern.`);
  }
  // v391 ROBOTS (SP v391 PLAN R0): an API endpoint's hosts are a portable pattern anchored at both ends, its path a
  // portable pattern anchored at the path's start with its first segment written out (no catch-all), its query one
  // `<name>=<value>`; a kind that obeys robots.txt (Workday's) has none; one that reads its API alone names some.
  if (spec.obeysRobots && spec.apiEndpoints?.length) throw new Error(`${where}: a kind that obeys robots.txt has no API endpoint exempt from it.`);
  for (const api of spec.apiEndpoints ?? []) {
    const hosts = api.hosts ?? spec.hosts;
    if (!hosts || !isPortableHostPattern(hosts) || !hosts.startsWith('^') || !hosts.endsWith('$')) {
      throw new Error(`${where}: its API endpoint's hosts ${hosts ?? '(none)'} are not a portable pattern anchored at both ends.`);
    }
    if (!isPortableHostPattern(api.path) || !API_PATH_START.test(api.path)) {
      throw new Error(`${where}: its API endpoint's path ${api.path} is not a portable pattern starting ^/<a written segment>.`);
    }
    // v391 FIX-S (D6): several parameters, every one `<name>=<value>` (all of them required).
    if (api.query !== undefined && (api.query.length === 0 || !api.query.every((parameter) => API_QUERY.test(parameter)))) {
      throw new Error(`${where}: its API endpoint's query ${api.query.join('&') || '(none)'} is not one or more <name>=<value>.`);
    }
  }
  if (spec.readsApiOnly && !spec.apiEndpoints?.length) throw new Error(`${where}: a kind that reads its API alone names its API endpoints.`);
  if (spec.obeysRobots && spec.neverRead) throw new Error(`${where}: a never-read kind reads nothing, so it obeys no robots.txt.`);
  if (spec.neverRead && spec.hosts === null) throw new Error(`${where}: a never-read kind needs its hosts (the requests refused).`);
  // end v391 ROBOTS
  if (spec.parseLinkFirst && !spec.parseLink) throw new Error(`${where}: its own link reader comes first, so it needs one (parseLink).`); // v391 SR
  if (spec.row.precedence < 0 || spec.row.precedence > 4) throw new Error(`${where}: precedence is 0 to 4.`);
  if (spec.examples.length === 0) throw new Error(`${where} needs example links.`);
  return Object.freeze({
    ...spec,
    boardOfConfig: spec.boardOfConfig ?? ((config: Record<string, unknown>) => (typeof config[spec.configKey] === 'string' ? (config[spec.configKey] as string) : null)),
  });
}
