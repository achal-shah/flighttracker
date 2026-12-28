using Azure.Core;
using Microsoft.Extensions.Options;

namespace FlightTracker.Proxy;

public sealed class FlightsTokenProvider : IDisposable
{
    private static readonly TimeSpan RefreshBuffer = TimeSpan.FromMinutes(2);

    private readonly TokenCredential _credential;
    private readonly ProxyOptions _options;
    private readonly SemaphoreSlim _lock = new(1, 1);

    private AccessToken? _cachedToken;

    public FlightsTokenProvider(TokenCredential credential, IOptions<ProxyOptions> options)
    {
        _credential = credential;
        _options = options.Value;
    }

    public async ValueTask<string> GetAccessTokenAsync(CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(_options.Scope))
        {
            throw new InvalidOperationException(
                $"Configuration '{ProxyOptions.SectionName}:{nameof(ProxyOptions.Scope)}' must be set when auth is enabled.");
        }

        var current = _cachedToken;
        if (IsValid(current))
        {
            return current!.Value.Token;
        }

        await _lock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            current = _cachedToken;
            if (IsValid(current))
            {
                return current!.Value.Token;
            }

            var request = new TokenRequestContext([_options.Scope]);
            var token = await _credential.GetTokenAsync(request, cancellationToken).ConfigureAwait(false);
            _cachedToken = token;
            return token.Token;
        }
        finally
        {
            _lock.Release();
        }
    }

    public void Invalidate()
    {
        _cachedToken = null;
    }

    private static bool IsValid(AccessToken? token)
        => token.HasValue && token.Value.ExpiresOn - RefreshBuffer > DateTimeOffset.UtcNow;

    public void Dispose() => _lock.Dispose();
}
