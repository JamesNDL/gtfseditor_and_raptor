// Small helpers every route file uses: an error that carries its HTTP status, and number parsers.

/** An error Fastify sends with this status code and message. */
export const fail = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode });

/** A whole number of 0 or more from a URL parameter or query, or a 400. */
export const int = (value: unknown): number => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0)
    throw Object.assign(new Error('Expected a whole number'), { statusCode: 400 });
  return n;
};

/**
 * The database refused a value as a number (its code 22P02), which is what an id that is not a
 * number comes to once it reaches a query: answered as a 400 in plain words, not a 500 in the
 * database's. Every other error is handed back as it is.
 */
export const asBadRequest = (err: unknown): unknown =>
  err instanceof Error && (err as { code?: unknown }).code === '22P02'
    ? fail(400, 'That change names something by an id that is not a whole number')
    : err;

export const notFound = (what: string) =>
  Object.assign(new Error(`${what} not found`), { statusCode: 404 });
