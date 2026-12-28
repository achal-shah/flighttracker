using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Azure.Functions.Worker;
using Microsoft.Extensions.Logging;

namespace FlightTracker.Proxy;

public sealed partial class ProxyFunctions
{
    private const int MaxLocationIdLength = 20;

    private readonly FlightsApiProxyClient _proxyClient;
    private readonly ILogger<ProxyFunctions> _logger;

    public ProxyFunctions(FlightsApiProxyClient proxyClient, ILogger<ProxyFunctions> logger)
    {
        _proxyClient = proxyClient;
        _logger = logger;
    }

    [Function("GetLocation")]
    public async Task<IActionResult> GetLocationAsync(
        [HttpTrigger(AuthorizationLevel.Anonymous, "get", Route = "locations/{locationId}")] HttpRequest req,
        string locationId,
        CancellationToken cancellationToken)
    {
        if (!IsValidLocationId(locationId))
        {
            return new BadRequestObjectResult(new { error = "locationId must be a numeric identifier." });
        }

        return await ExecuteProxyAsync(
            () => _proxyClient.GetLocationAsync(locationId, cancellationToken),
            req.Path).ConfigureAwait(false);
    }

    [Function("GetFlights")]
    public async Task<IActionResult> GetFlightsAsync(
        [HttpTrigger(AuthorizationLevel.Anonymous, "get", Route = "Flights/{locationId}/{daysAgo}/{hour?}")] HttpRequest req,
        string locationId,
        string daysAgo,
        string? hour,
        CancellationToken cancellationToken)
    {
        if (!IsValidLocationId(locationId))
        {
            return new BadRequestObjectResult(new { error = "locationId must be a numeric identifier." });
        }

        if (!int.TryParse(daysAgo, NumberStyles.None, CultureInfo.InvariantCulture, out var parsedDaysAgo) || parsedDaysAgo < 0)
        {
            return new BadRequestObjectResult(new { error = "daysAgo must be a non-negative integer." });
        }

        int? parsedHour = null;
        if (!string.IsNullOrEmpty(hour))
        {
            if (!int.TryParse(hour, NumberStyles.None, CultureInfo.InvariantCulture, out var h) || h < 0 || h > 23)
            {
                return new BadRequestObjectResult(new { error = "hour must be an integer between 0 and 23." });
            }

            parsedHour = h;
        }

        return await ExecuteProxyAsync(
            () => _proxyClient.GetFlightsAsync(locationId, parsedDaysAgo, parsedHour, cancellationToken),
            req.Path).ConfigureAwait(false);
    }

    private async Task<IActionResult> ExecuteProxyAsync(Func<Task<ProxyResponse>> action, PathString path)
    {
        try
        {
            var result = await action().ConfigureAwait(false);
            return new ContentResult
            {
                StatusCode = result.StatusCode,
                ContentType = result.ContentType,
                Content = result.Body
            };
        }
        catch (OperationCanceledException)
        {
            return new StatusCodeResult(StatusCodes.Status499ClientClosedRequest);
        }
        catch (InvalidOperationException ex)
        {
            _logger.LogError(ex, "Proxy configuration error while handling {Path}.", path);
            return new ObjectResult(new { error = "Proxy is not configured correctly." })
            {
                StatusCode = StatusCodes.Status500InternalServerError
            };
        }
        catch (HttpRequestException ex)
        {
            _logger.LogError(ex, "Upstream request failed while handling {Path}.", path);
            return new ObjectResult(new { error = "Failed to reach upstream flights API." })
            {
                StatusCode = StatusCodes.Status502BadGateway
            };
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Unexpected error while handling {Path}.", path);
            return new ObjectResult(new { error = "Unexpected proxy error." })
            {
                StatusCode = StatusCodes.Status502BadGateway
            };
        }
    }

    private static bool IsValidLocationId(string value)
        => !string.IsNullOrEmpty(value)
           && value.Length <= MaxLocationIdLength
           && DigitsOnly().IsMatch(value);

    [GeneratedRegex(@"^\d+$")]
    private static partial Regex DigitsOnly();
}
