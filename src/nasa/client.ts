import "dotenv/config";

const BASE_URL = "https://api.nasa.gov";

/**
 * NASA API key. Falls back to `DEMO_KEY` (rate-limited to 30/hour, 50/day,
 * shared across all callers using it). For workshop attendees: get a free
 * personal key at https://api.nasa.gov/ — it arrives instantly by email.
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
 * Thin wrapper around `fetch`:
 *   - prefixes `BASE_URL`
 *   - injects `api_key`
 *   - drops `undefined` params (so optional Zod fields don't become "undefined" strings)
 *   - throws `NasaApiError` for non-2xx
 */
export async function nasaFetch<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined> = {},
): Promise<T> {
  const url = new URL(path, BASE_URL);
  url.searchParams.set("api_key", API_KEY);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }

  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new NasaApiError(
      `NASA API ${res.status} ${res.statusText} for ${path}`,
      res.status,
      body,
    );
  }
  return (await res.json()) as T;
}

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
