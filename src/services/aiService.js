const AI_CHAT_URL = "/api/ai/chat";

export async function sendAiChatRequest(request) {
  const response = await fetch(AI_CHAT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });

  const responseText = await response.text();
  let data = null;
  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      if (response.ok) {
        throw new Error("TripMate's server returned an invalid response.");
      }
    }
  }

  if (!response.ok) {
    throw new Error(data?.message || data?.detail || "Trip preferences could not be sent.");
  }

  if (data === null) {
    throw new Error("TripMate's server returned an empty response.");
  }
  return data;
}
