
export default async function handler(req, res) {
  const { url } = req.query;

  if (!url) {
    return res.status(400).json({ error: 'URL parameter is required' });
  }

  try {
    const targetUrl = decodeURIComponent(url);
    
    // Server-side fetch to Binance (No CORS restrictions here)
    const response = await fetch(targetUrl, {
      headers: {
        'Content-Type': 'application/json',
        // Optional: Add user-agent if Binance blocks generic node fetchers
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36' 
      }
    });

    if (!response.ok) {
      throw new Error(`Binance API responded with status: ${response.status}`);
    }

    const data = await response.json();

    // Cache the response for 10 seconds to save quota and speed up re-renders
    res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate');
    
    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Proxy failed', details: error.message });
  }
}
