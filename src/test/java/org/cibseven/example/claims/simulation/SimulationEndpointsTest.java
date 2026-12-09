package org.cibseven.example.claims.simulation;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Behavior of the simulated claims system and image forensics, as the process models expect it (JSON shapes,
 * status codes, Base64 files, the SHA-256 rule for edited photos).
 */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=jdbc:h2:mem:example-test;DB_CLOSE_DELAY=-1",
    "camunda.bpm.job-execution.enabled=false",
    "example.simulation.forensics-outage-marker=target/test-forensics-outage",
    "example.simulation.claims-list-origins=http://localhost:8080"
})
class SimulationEndpointsTest {

  @Value("${local.server.port}")
  int port;

  @Autowired
  ObjectMapper objectMapper;

  @Autowired
  Fixtures fixtures;

  private final HttpClient http = HttpClient.newHttpClient();

  /** The control center form of a separate Run may read the list, from the configured address only, never a claim. */
  @Test
  void sharesOnlyTheListAndOnlyWithTheConfiguredAddress() throws Exception {
    HttpResponse<String> allowed = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/claims-system/claims"))
        .header("Origin", "http://localhost:8080").GET().build(), HttpResponse.BodyHandlers.ofString());
    assertThat(allowed.statusCode()).isEqualTo(200);
    assertThat(allowed.headers().firstValue("Access-Control-Allow-Origin")).hasValue("http://localhost:8080");

    HttpResponse<String> other = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/claims-system/claims"))
        .header("Origin", "http://example.org").GET().build(), HttpResponse.BodyHandlers.ofString());
    assertThat(other.statusCode()).isEqualTo(200);
    assertThat(other.headers().firstValue("Access-Control-Allow-Origin")).isEmpty();

    HttpResponse<String> claim = http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/claims-system/claims/S-2026-0042"))
        .header("Origin", "http://localhost:8080").GET().build(), HttpResponse.BodyHandlers.ofString());
    assertThat(claim.statusCode()).isEqualTo(200);
    assertThat(claim.headers().firstValue("Access-Control-Allow-Origin")).isEmpty();
  }

  @Test
  void listsOpenClaimsWithoutFiles() throws Exception {
    HttpResponse<String> response = send("GET", "/api/claims-system/claims", null);

    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("Content-Type")).hasValue("application/json;charset=UTF-8");
    assertThat(response.headers().firstValue("Cache-Control")).hasValue("no-store");
    JsonNode claims = objectMapper.readTree(response.body());
    assertThat(claims.size()).isEqualTo(2);
    assertThat(fieldNames(claims.get(0))).containsExactly("claimNumber", "policyHolder", "vehicle",
        "contractLicensePlate", "damageDate", "damageLocation", "receivedAt", "description", "photos");
    assertThat(claims.get(0).get("claimNumber").asString()).isEqualTo("S-2026-0042");
    assertThat(claims.get(0).get("photos").asInt()).isEqualTo(1);
    assertThat(claims.get(1).get("claimNumber").asString()).isEqualTo("S-2026-0043");
    assertThat(claims.get(1).get("photos").asInt()).isEqualTo(3);
  }

  @Test
  void returnsOneClaimWithReportAndPhotosAsBase64() throws Exception {
    HttpResponse<String> response = send("GET", "/api/claims-system/claims/S-2026-0042", null);

    assertThat(response.statusCode()).isEqualTo(200);
    JsonNode claim = objectMapper.readTree(response.body());
    assertThat(claim.get("policyHolder").asString()).isEqualTo("Erika Musterfrau");
    JsonNode documents = claim.get("documents");
    assertThat(documents.size()).isEqualTo(2);
    assertThat(fieldNames(documents.get(0))).containsExactly("kind", "fileName", "mimeType", "content");
    assertThat(documents.get(0).get("kind").asString()).isEqualTo("report");
    assertThat(documents.get(0).get("mimeType").asString()).isEqualTo("application/pdf");
    assertThat(documents.get(1).get("kind").asString()).isEqualTo("photo");
    assertThat(documents.get(1).get("fileName").asString()).isEqualTo("s42-detail.jpg");
    assertThat(documents.get(1).get("mimeType").asString()).isEqualTo("image/jpeg");
    assertThat(Base64.getDecoder().decode(documents.get(1).get("content").asString()))
        .isEqualTo(fixtures.read("s42-detail.jpg"));
  }

  @Test
  void answersUnknownClaimsPathsAndMethods() throws Exception {
    HttpResponse<String> unknownClaim = send("GET", "/api/claims-system/claims/S-1", null);
    assertThat(unknownClaim.statusCode()).isEqualTo(404);
    assertThat(objectMapper.readTree(unknownClaim.body()).get("error").asString())
        .isEqualTo("Claim S-1 is not known in the claims system");

    HttpResponse<String> unknownPath = send("GET", "/api/claims-system/contracts", null);
    assertThat(unknownPath.statusCode()).isEqualTo(404);
    assertThat(objectMapper.readTree(unknownPath.body()).get("error").asString())
        .isEqualTo("Unknown path /api/claims-system/contracts");

    HttpResponse<String> post = send("POST", "/api/claims-system/claims", "{}");
    assertThat(post.statusCode()).isEqualTo(405);
    assertThat(objectMapper.readTree(post.body()).get("error").asString()).isEqualTo("GET only");
  }

  @Test
  void forensicsFlagsTheEditedPhotoByChecksumNotByName() throws Exception {
    String request = objectMapper.writeValueAsString(Map.of("claimNumber", "S-2026-0042", "images", List.of(
        image("photo1", "s42-detail.jpg"),
        image("photo2", "s42-overview-edited.jpg"))));

    HttpResponse<String> response = send("POST", "/api/forensics", request);

    assertThat(response.statusCode()).isEqualTo(200);
    JsonNode result = objectMapper.readTree(response.body());
    assertThat(result.get("finding").asString())
        .matches("2 photo\\(s\\) checked \\(\\d+ KB\\)\\. Note: photo2 shows traces of subsequent editing "
            + "\\(simulation\\)\\.");
    assertThat(result.get("images").get(0).get("edited").asBoolean()).isFalse();
    assertThat(result.get("images").get(1).get("edited").asBoolean()).isTrue();
    assertThat(result.get("images").get(1).get("bytes").asInt())
        .isEqualTo(fixtures.read("s42-overview-edited.jpg").length);
  }

  @Test
  void forensicsFindsNothingOnOriginalPhotos() throws Exception {
    String request = objectMapper.writeValueAsString(Map.of("images", List.of(image("photo1", "s42-detail.jpg"),
        image("photo2", "s42-overview.jpg"), image("photo3", "s42-overview-blurred.jpg"))));

    JsonNode result = objectMapper.readTree(send("POST", "/api/forensics", request).body());

    assertThat(result.get("finding").asString()).endsWith("No anomalies (simulation).");
  }

  /** Of all photos of S-2026-0042 and the sample photos, the simulation flags exactly the edited one. */
  @Test
  void forensicsFlagsExactlyTheEditedPhotoAmongAllPhotosOfTheClaim() throws Exception {
    String request = objectMapper.writeValueAsString(Map.of("images", List.of(image("photo1", "s42-detail.jpg"),
        image("photo2", "s42-overview.jpg"), image("photo3", "s42-overview-blurred.jpg"),
        image("photo4", "s42-overview-edited.jpg"))));

    JsonNode result = objectMapper.readTree(send("POST", "/api/forensics", request).body());

    List<Boolean> edited = new java.util.ArrayList<>();
    result.get("images").forEach(i -> edited.add(i.get("edited").asBoolean()));
    assertThat(edited).containsExactly(false, false, false, true);
    assertThat(result.get("finding").asString()).endsWith("Note: photo4 shows traces of subsequent editing (simulation).");
  }

  @Test
  void forensicsRejectsRequestsWithoutImagesAndOtherMethods() throws Exception {
    HttpResponse<String> empty = send("POST", "/api/forensics", "{\"images\":[]}");
    assertThat(empty.statusCode()).isEqualTo(400);
    assertThat(objectMapper.readTree(empty.body()).get("finding").asString())
        .isEqualTo("Forensics service: no images in the request");

    HttpResponse<String> get = send("GET", "/api/forensics", null);
    assertThat(get.statusCode()).isEqualTo(405);
    assertThat(objectMapper.readTree(get.body()).get("finding").asString()).isEqualTo("Forensics service: POST only");
  }

  @Test
  void forensicsAnswers503WhileTheOutageMarkerExists() throws Exception {
    Path marker = Path.of("target/test-forensics-outage");
    Files.createDirectories(marker.getParent());
    Files.writeString(marker, "test");
    try {
      HttpResponse<String> response = send("POST", "/api/forensics", "{\"images\":[]}");
      assertThat(response.statusCode()).isEqualTo(503);
      assertThat(objectMapper.readTree(response.body()).get("finding").asString())
          .isEqualTo("Forensics service under maintenance");
    } finally {
      Files.delete(marker);
    }
  }

  private Map<String, String> image(String name, String fixture) {
    return Map.of("name", name, "fileName", "photo.jpg", "mimeType", "image/jpeg",
        "content", Base64.getEncoder().encodeToString(fixtures.read(fixture)));
  }

  private static List<String> fieldNames(JsonNode node) {
    return node.propertyNames().stream().toList();
  }

  private HttpResponse<String> send(String method, String path, String body) throws Exception {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
        .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body))
        .header("Content-Type", "application/json");
    return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
  }
}
