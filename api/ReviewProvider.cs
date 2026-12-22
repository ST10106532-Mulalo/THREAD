using System.Text.Json;

// Only wired in the isolated review process. No network traffic or live key.
internal sealed class ReviewProvider : HttpMessageHandler
{
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellation)
    {
        if (request.Method == HttpMethod.Get)
            return new(System.Net.HttpStatusCode.OK) { Content = JsonContent.Create(new { supportedGenerationMethods = new[] { "generateContent" } }) };
        var body = await request.Content!.ReadAsStringAsync(cancellation);
        await Task.Delay(500, cancellation);
        var text = body.Contains("inlineData") ? "Send report to [unclear] tomorrow." : JsonSerializer.Serialize(
            new Extraction("Report delivery", [new Suggestion("Send report", "", "tomorrow", "Medium", "Reports", "Who is sending?", [], "Send report to Mulalo tomorrow.")]), Analyst.Json);
        return new(System.Net.HttpStatusCode.OK) { Content = JsonContent.Create(new { candidates = new[] { new { finishReason = "STOP", content = new { parts = new[] { new { text } } } } } }) };
    }
}
