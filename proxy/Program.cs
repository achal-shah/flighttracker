using Azure.Core;
using Azure.Identity;
using FlightTracker.Proxy;
using Microsoft.Azure.Functions.Worker.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

var builder = FunctionsApplication.CreateBuilder(args);

builder.ConfigureFunctionsWebApplication();

builder.Services
    .AddOptions<ProxyOptions>()
    .Bind(builder.Configuration.GetSection(ProxyOptions.SectionName))
    .Validate(
        o => !string.IsNullOrWhiteSpace(o.BaseUrl)
             && Uri.TryCreate(o.BaseUrl, UriKind.Absolute, out var uri)
             && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp),
        $"'{ProxyOptions.SectionName}:{nameof(ProxyOptions.BaseUrl)}' must be a valid absolute http/https URL.")
    .Validate(
        o => o.DisableAuth || !string.IsNullOrWhiteSpace(o.Scope),
        $"'{ProxyOptions.SectionName}:{nameof(ProxyOptions.Scope)}' is required unless DisableAuth is true.")
    .ValidateOnStart();

builder.Services.AddMemoryCache();

builder.Services.AddSingleton<TokenCredential>(sp =>
{
    var options = sp.GetRequiredService<IOptions<ProxyOptions>>().Value;

    return string.IsNullOrWhiteSpace(options.ManagedIdentityClientId)
        ? new ManagedIdentityCredential(ManagedIdentityId.SystemAssigned)
        : new ManagedIdentityCredential(ManagedIdentityId.FromUserAssignedClientId(options.ManagedIdentityClientId));
});

builder.Services.AddSingleton<FlightsTokenProvider>();
builder.Services.AddSingleton<FlightsApiProxyClient>();

builder.Services.AddHttpClient(FlightsApiProxyClient.HttpClientName, (sp, client) =>
{
    var options = sp.GetRequiredService<IOptions<ProxyOptions>>().Value;
    var baseUrl = options.BaseUrl.TrimEnd('/') + "/";
    client.BaseAddress = new Uri(baseUrl, UriKind.Absolute);
    client.Timeout = TimeSpan.FromSeconds(Math.Clamp(options.TimeoutSeconds, 5, 120));
});

builder.Build().Run();
