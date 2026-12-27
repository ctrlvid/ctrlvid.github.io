/** Something went wrong. The message is written for the person using this. */
export class Problem extends Error {
  constructor(
    message: string,
    readonly reason: string,
    /** Seconds until it's worth trying again, if the service said so. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
  }
}

/** Do something, and get what to show if that fails. */
export async function attempt(
  action: () => Promise<unknown>,
): Promise<string | undefined> {
  try {
    await action();
  } catch (error) {
    return explain(error);
  }
}

/** What to show for anything that was thrown. */
export function explain(error: unknown): string {
  if (error instanceof Problem) return error.message;
  console.error(error);
  if (error instanceof DOMException && error.name === "QuotaExceededError") {
    return "This browser has no room left for your library. Free up some space on this device.";
  }
  return "Something went wrong. Reload the page and try again.";
}
