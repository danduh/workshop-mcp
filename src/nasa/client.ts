import "dotenv/config";
import { currentParent } from "../util/langfuse.js";
import { memoize } from "../util/cache.js";

const BASE_URL = "https://api.nasa.gov";
const IMAGES_BASE_URL = "https://images-api.nasa.gov";

/** Cache TTL for NASA responses. APOD, Mars data, etc. are immutable per
 *  parameter set, so 5 minutes is fine and dramatically cuts repeat traffic. */
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * NASA API key. Falls back to `DEMO_KEY` (rate-limited to 30/hour, 50/day,
 * shared across all callers using it). Workshop attendees: get a free
 * personal key at https://api.nasa.gov/ — it arrives instantly by email.
 *
 * Note: the NASA Image and Video Library (`images-api.nasa.gov`) is a
 * separate service and does NOT require an API key.
 */
const API_KEY: string = process.env.NASA_API_KEY ?? "DEMO_KEY";

export class NasaApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: string,
  ) {
    super(message);
    this.name = "NasaApiError";
  }
}

/**
 * Thin wrapper around `fetch` for endpoints on `api.nasa.gov`:
 *   - prefixes `BASE_URL`
 *   - injects `api_key`
 *   - drops `undefined` params (so optional Zod fields don't become "undefined" strings)
 *   - throws `NasaApiError` for non-2xx
 */
export interface FetchOptions {
  signal?: AbortSignal;
}

export async function nasaFetch<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined> = {},
  options: FetchOptions = {},
): Promise<T> {
  const url = new URL(path, BASE_URL);
  url.searchParams.set("api_key", API_KEY);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }
  return fetchJson<T>(url, "NASA API", options);
}

async function fetchJson<T>(url: URL, label: string, options: FetchOptions = {}): Promise<T> {
  // The cache key intentionally drops the api_key — it's the same secret on
  // every request and would just bloat keys. memoize() emits cache:hit /
  // cache:miss events on the active Langfuse trace so you can see hit ratios
  // in the dashboard.
  const cacheKey = `${label}:${redact(url)}`;
  return memoize(cacheKey, CACHE_TTL_MS, () => doFetch<T>(url, label, options));
}

async function doFetch<T>(url: URL, label: string, options: FetchOptions): Promise<T> {
  const start = Date.now();

  // If a tool trace is active, attach this fetch as a child span. Otherwise no-op.
  const span = currentParent()?.span({
    name: `fetch:${label}`,
    input: { method: "GET", url: redact(url) },
  });

  let res: Response;
  try {
    res = await fetch(url, { signal: options.signal });
  } catch (err) {
    span?.end({
      level: "ERROR",
      statusMessage: err instanceof Error ? err.message : String(err),
      output: { duration_ms: Date.now() - start },
    });
    throw err;
  }

  const duration_ms = Date.now() - start;
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    span?.end({
      level: "WARNING",
      statusMessage: `${res.status} ${res.statusText}`,
      output: { status: res.status, duration_ms, body_preview: body.slice(0, 200) },
    });
    throw new NasaApiError(
      `${label} ${res.status} ${res.statusText} for ${url.pathname}`,
      res.status,
      body,
    );
  }

  const data = (await res.json()) as T;
  span?.end({ output: { status: res.status, duration_ms } });
  return data;
}

/** Strip the api_key query param so it doesn't end up in trace inputs. */
function redact(url: URL): string {
  const u = new URL(url);
  if (u.searchParams.has("api_key")) u.searchParams.set("api_key", "***");
  return u.toString();
}

// ---------------------------------------------------------------------------
// APOD
// ---------------------------------------------------------------------------

export interface ApodResponse {
  date: string;
  title: string;
  explanation: string;
  url: string;
  hdurl?: string;
  media_type: "image" | "video";
  copyright?: string;
  service_version: string;
}

export async function getApod(args: {
  date?: string | undefined;
  hd?: boolean | undefined;
}): Promise<ApodResponse> {
  return nasaFetch<ApodResponse>("/planetary/apod", args);
}

// ---------------------------------------------------------------------------
// NASA Image and Video Library
// ---------------------------------------------------------------------------

export interface ImageSearchData {
  title: string;
  description?: string;
  date_created: string;
  nasa_id: string;
  keywords?: string[];
  media_type: string;
  center?: string;
  photographer?: string;
}

export interface ImageSearchLink {
  href: string;
  rel: string;
  render?: string;
}

export interface ImageSearchItem {
  data: ImageSearchData[];
  links?: ImageSearchLink[];
}

export interface ImageSearchResponse {
  collection: {
    items: ImageSearchItem[];
    metadata?: { total_hits?: number };
  };
}

export async function searchImages(args: {
  q?: string | undefined;
  nasa_id?: string | undefined;
  media_type?: "image" | "video" | "audio" | undefined;
  year_start?: string | undefined;
  year_end?: string | undefined;
  page_size?: number | undefined;
}): Promise<ImageSearchResponse> {
  const url = new URL("/search", IMAGES_BASE_URL);
  for (const [key, value] of Object.entries(args)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return fetchJson<ImageSearchResponse>(url, "NASA Images API");
}

export interface ImageAssetResponse {
  collection: {
    items: Array<{ href: string }>;
  };
}

export async function getImageAssets(nasaId: string): Promise<ImageAssetResponse> {
  const url = new URL(`/asset/${encodeURIComponent(nasaId)}`, IMAGES_BASE_URL);
  return fetchJson<ImageAssetResponse>(url, "NASA Images API");
}

/** Combines `/search?nasa_id=` (metadata) with `/asset/` (URLs). */
export async function getImageDetails(nasaId: string): Promise<{
  nasa_id: string;
  title?: string;
  description?: string;
  date_created?: string;
  media_type?: string;
  keywords?: string[];
  center?: string;
  photographer?: string;
  assets: Array<{ href: string }>;
}> {
  const [search, assets] = await Promise.all([
    searchImages({ nasa_id: nasaId }),
    getImageAssets(nasaId),
  ]);
  const item = search.collection.items[0];
  const data = item?.data[0];
  return {
    nasa_id: nasaId,
    title: data?.title,
    description: data?.description,
    date_created: data?.date_created,
    media_type: data?.media_type,
    keywords: data?.keywords,
    center: data?.center,
    photographer: data?.photographer,
    assets: assets.collection.items,
  };
}

// ---------------------------------------------------------------------------
// EPIC (Earth Polychromatic Imaging Camera)
// ---------------------------------------------------------------------------

export interface EpicImage {
  identifier: string;
  caption: string;
  image: string;
  date: string;
  centroid_coordinates: { lat: number; lon: number };
  coords?: unknown;
}

export async function getEpicForDate(date: string): Promise<EpicImage[]> {
  return nasaFetch<EpicImage[]>(`/EPIC/api/natural/date/${date}`);
}

export async function getEpicAvailableDates(): Promise<string[]> {
  const raw = await nasaFetch<Array<{ date: string }>>("/EPIC/api/natural/all");
  return raw.map((d) => d.date);
}

// ---------------------------------------------------------------------------
// Near-Earth Objects
// ---------------------------------------------------------------------------

export interface NeoCloseApproach {
  close_approach_date: string;
  miss_distance: { kilometers: string };
  relative_velocity: { kilometers_per_second: string };
}

export interface NearEarthObject {
  id: string;
  name: string;
  is_potentially_hazardous_asteroid: boolean;
  estimated_diameter: {
    meters: { estimated_diameter_min: number; estimated_diameter_max: number };
  };
  close_approach_data: NeoCloseApproach[];
}

export interface NeoFeedResponse {
  element_count: number;
  near_earth_objects: Record<string, NearEarthObject[]>;
}

export async function getNeoFeed(
  args: { start_date: string; end_date: string },
  options: FetchOptions = {},
): Promise<NeoFeedResponse> {
  return nasaFetch<NeoFeedResponse>("/neo/rest/v1/feed", args, options);
}
