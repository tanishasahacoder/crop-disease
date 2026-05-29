export async function getCropCareResponse(
  query: string,
  history: any[] = []
) {
  try {
    if (!query || query.trim().length === 0) {
      return { error: true, message: 'Please say something first.' };
    }

    const response = await fetch('/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: query.trim(), history }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return {
        error: true,
        message: errorData.message || 'Server error. Please try again.',
      };
    }

    const data = await response.json();

    return {
      error: data.error || false,
      text: data.text || '',
      message: data.message || '',
    };
  } catch (err) {
    console.error('Frontend AI Error:', err);
    return {
      error: true,
      message: "I'm having trouble connecting. Please check your internet and try again.",
    };
  }
}