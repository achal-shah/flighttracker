using System.Net;
using System.Net.Http.Headers;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace FlightTracker.Proxy;

public sealed record ProxyResponse(int StatusCode, string ContentType, string Body);

public sealed class FlightsApiProxyClient
{
    public const string HttpClientName = "FlightsApi";

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly FlightsTokenProvider _tokenProvider;
    private readonly IMemoryCache _cache;
    private readonly ProxyOptions _options;
    private readonly ILogger<FlightsApiProxyClient> _logger;

    public FlightsApiProxyClient(
        IHttpClientFactory httpClientFactory,
        FlightsTokenProvider tokenProvider,
        IMemoryCache cache,
        IOptions<ProxyOptions> options,
        ILogger<FlightsApiProxyClient> logger)
    {
        _httpClientFactory = httpClientFactory;
        _tokenProvider = tokenProvider;
        _cache = cache;
        _options = options.Value;
        _logger = logger;
    }

    public Task<ProxyResponse> GetLocationAsync(string locationId, CancellationToken cancellationToken)
    {
        var path = $"api/locations/{Uri.EscapeDataString(locationId)}";
        var cacheKey = $"loc:{locationId}";
        var ttl = TimeSpan.FromSeconds(Math.Max(0, _options.LocationCacheSeconds));
        return GetCachedAsync(cacheKey, path, ttl, cancellationToken);
    }

    public Task<ProxyResponse> GetFlightsAsync(
        string locationId,
        int daysAgo,
        int? hour,
        CancellationToken cancellationToken)
    {
        var path = hour.HasValue
            ? $"api/Flights/{Uri.EscapeDataString(locationId)}/{daysAgo}/{hour.Value}"
            : $"api/Flights/{Uri.EscapeDataString(locationId)}/{daysAgo}";

        var cacheKey = hour.HasValue
            ? $"flights:{locationId}:{daysAgo}:{hour.Value}"
            : $"flights:{locationId}:{daysAgo}";

        var ttlSeconds = daysAgo == 0
            ? _options.TodayFlightsCacheSeconds
            : _options.HistoricalFlightsCacheSeconds;

        return GetCachedAsync(cacheKey, path, TimeSpan.FromSeconds(Math.Max(0, ttlSeconds)), cancellationToken);
    }

    private async Task<ProxyResponse> GetCachedAsync(
        string cacheKey,
        string relativePath,
        TimeSpan ttl,
        CancellationToken cancellationToken)
    {
        if (ttl > TimeSpan.Zero && _cache.TryGetValue(cacheKey, out ProxyResponse? cached) && cached is not null)
        {
            return cached;
        }

        var response = await SendWithRetryOnUnauthorizedAsync(relativePath, cancellationToken).ConfigureAwait(false);

        if (ttl > TimeSpan.Zero && response.StatusCode == (int)HttpStatusCode.OK)
        {
            _cache.Set(cacheKey, response, new MemoryCacheEntryOptions
            {
                AbsoluteExpirationRelativeToNow = ttl
            });
        }

        return response;
    }

    private async Task<ProxyResponse> SendWithRetryOnUnauthorizedAsync(
        string relativePath,
        CancellationToken cancellationToken)
    {
        var response = await SendAsync(relativePath, cancellationToken).ConfigureAwait(false);

        if (!_options.DisableAuth && response.StatusCode == (int)HttpStatusCode.Unauthorized)
        {
            _logger.LogWarning("Upstream returned 401 for {Path}; invalidating cached token and retrying once.", relativePath);
            _tokenProvider.Invalidate();
            response = await SendAsync(relativePath, cancellationToken).ConfigureAwait(false);
        }

        return response;
    }

    private async Task<ProxyResponse> SendAsync(string relativePath, CancellationToken cancellationToken)
    {
        var client = _httpClientFactory.CreateClient(HttpClientName);

        using var request = new HttpRequestMessage(HttpMethod.Get, relativePath);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));

        if (!_options.DisableAuth)
        {
            var token = await _tokenProvider.GetAccessTokenAsync(cancellationToken).ConfigureAwait(false);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        using var upstreamResponse = await client
            .SendAsync(request, HttpCompletionOption.ResponseContentRead, cancellationToken)
            .ConfigureAwait(false);

        var body = await upstreamResponse.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
        var contentType = upstreamResponse.Content.Headers.ContentType?.ToString() ?? "application/json; charset=utf-8";

        if (!upstreamResponse.IsSuccessStatusCode)
        {
            _logger.LogWarning(
                "Upstream request to {Path} returned HTTP {StatusCode}.",
                relativePath,
                (int)upstreamResponse.StatusCode);
        }

        return new ProxyResponse((int)upstreamResponse.StatusCode, contentType, body);
    }
}
