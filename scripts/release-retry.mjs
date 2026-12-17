import { setTimeout as sleep } from 'node:timers/promises';

// Only an explicitly pending read can be repeated. Never wrap a write here.
export class PendingRead extends Error {}

export async function retryRead(read, delaysInSeconds, wait = sleep) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof PendingRead) || attempt >= delaysInSeconds.length) throw error;
      const seconds = delaysInSeconds[attempt];
      console.warn(`${error.message}. Retrying read ${attempt + 1}/${delaysInSeconds.length} in ${seconds}s`);
      await wait(seconds * 1000);
    }
  }
}
