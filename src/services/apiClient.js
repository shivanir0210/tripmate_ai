export async function requestJson(url, options = {}) {
  const { signal: externalSignal, ...fetchOptions } = options;
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) {
      const abortErr = new Error("Aborted");
      abortErr.name = "AbortError";
      throw abortErr;
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const timeoutId = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(url, {
      cache: "no-store",
      ...fetchOptions,
      signal: controller.signal,
    });
    const responseText = await response.text();
    let data = null;

    if (responseText) {
      try {
        data = JSON.parse(responseText);
      } catch {
        if (response.ok) {
          throw new Error("The server returned an invalid response.");
        }
      }
    }

    if (!response.ok) {
      throw new Error(data?.detail || data?.message || "The request could not be completed.");
    }
    if (response.status === 204 || response.status === 205) {
      return null;
    }
    if (data === null) {
      throw new Error("The server returned an empty response.");
    }
    return data;
  } catch (error) {
    if (error.name === "AbortError") {
      if (externalSignal?.aborted) throw error;
      throw new Error("The request timed out. Please try again.");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}
