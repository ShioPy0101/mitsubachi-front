export function boundedAudioRangeFetch(
  fetchRange: typeof fetch = fetch,
  maxBytes = 64 * 1024 * 1024,
  maxRequests = 192,
): typeof fetch {
  let remainingBytes = maxBytes;
  let remainingRequests = maxRequests;
  return async (...args) => {
    if (remainingRequests-- <= 0 || remainingBytes <= 0) {
      throw new Error("Audio preview range limit exceeded");
    }
    const response = await fetchRange(...args);
    if (response.status === 416) return response;
    if (response.status !== 206 || !response.body) {
      await response.body?.cancel();
      throw new Error("Audio source does not support range requests");
    }
    const boundedBody = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          remainingBytes -= chunk.byteLength;
          if (remainingBytes < 0) throw new Error("Audio preview byte limit exceeded");
          controller.enqueue(chunk);
        },
      }),
    );
    return new Response(boundedBody, { status: 206, headers: response.headers });
  };
}
