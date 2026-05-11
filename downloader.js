import fetch from 'node-fetch';
import unzipper from 'unzipper';
import { PassThrough } from 'stream';
 
export const DEFAULT_SIMPLE_URL =
  'https://avaandmed.ariregister.rik.ee/sites/default/files/avaandmed/ettevotja_rekvisiidid__lihtandmed.csv.zip';

export const DEFAULT_GENERAL_URL =
  'https://avaandmed.ariregister.rik.ee/sites/default/files/avaandmed/ettevotja_rekvisiidid__yldandmed.json.zip';

async function streamZipEntry(url, entryRegex, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);

  const total = Number(res.headers.get('content-length')) || null;
  let downloaded = 0;

  const body = res.body;
  if (!body) throw new Error('Empty response body');

  const progress = new PassThrough();
  progress.on('data', (chunk) => {
    downloaded += chunk.length;
    if (onProgress) onProgress(downloaded, total);
  });

  const entryStream = progress.pipe(unzipper.ParseOne(entryRegex));
  body.pipe(progress);
  return entryStream;
}
 
/**
 * Fetch a zipped CSV and return a readable stream of the CSV contents.
 * Calls `onProgress(downloadedBytes, totalBytes | null)` as data arrives.
 */
export async function streamCsv(url = DEFAULT_SIMPLE_URL, onProgress) {
  return streamZipEntry(url, /\.csv$/i, onProgress);
}

/**
 * Fetch a zipped JSON and return a readable stream of the JSON contents.
 * Calls `onProgress(downloadedBytes, totalBytes | null)` as data arrives.
 */
export async function streamGeneralJson(url = DEFAULT_GENERAL_URL, onProgress) {
  return streamZipEntry(url, /\.json$/i, onProgress);
}

