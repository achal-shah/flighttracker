namespace FlightTracker.Proxy;

public sealed class ProxyOptions
{
    public const string SectionName = "FlightsApi";

    /// <summary>
    /// Base URL of the protected upstream flightsapi Function App (e.g. https://flightsapi.azurewebsites.net).
    /// </summary>
    public string BaseUrl { get; set; } = string.Empty;

    /// <summary>
    /// Microsoft Entra ID OAuth2 scope for acquiring bearer tokens (e.g. api://&lt;app-id&gt;/.default).
    /// </summary>
    public string Scope { get; set; } = string.Empty;

    /// <summary>
    /// Optional client ID when using a user-assigned Managed Identity. Leave empty for system-assigned Managed Identity.
    /// </summary>
    public string? ManagedIdentityClientId { get; set; }

    /// <summary>
    /// Local development escape hatch when targeting an unauthenticated local flightsapi instance.
    /// Must remain false in Azure.
    /// </summary>
    public bool DisableAuth { get; set; }

    public int TimeoutSeconds { get; set; } = 30;
    public int LocationCacheSeconds { get; set; } = 300;
    public int TodayFlightsCacheSeconds { get; set; } = 30;
    public int HistoricalFlightsCacheSeconds { get; set; } = 300;
}
