package org.cibseven.example.claims.simulation;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import org.cibseven.bpm.engine.ProcessEngine;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.ActiveProfiles;

import tools.jackson.databind.ObjectMapper;

/**
 * The profile "simulations": the application starts with the simulated claims system and image forensics only, for
 * the variant in which the process models run on a separate CIB seven Run. No engine, no engine REST API.
 */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT,
    properties = "example.simulation.forensics-outage-marker=target/test-forensics-outage-simulations")
@ActiveProfiles("simulations")
class SimulationsOnlyProfileTest {

  @Value("${local.server.port}")
  int port;

  @Autowired
  ApplicationContext context;

  @Autowired
  ObjectMapper objectMapper;

  @Autowired
  Fixtures fixtures;

  private final HttpClient http = HttpClient.newHttpClient();

  @Test
  void startsWithoutTheEngine_andServesBothSimulations() throws Exception {
    assertThat(context.getBeanNamesForType(ProcessEngine.class)).isEmpty();
    assertThat(send("GET", "/engine-rest/engine", null).statusCode()).isNotEqualTo(200);

    HttpResponse<String> claims = send("GET", "/api/claims-system/claims", null);
    assertThat(claims.statusCode()).isEqualTo(200);
    assertThat(objectMapper.readTree(claims.body()).size()).isEqualTo(2);

    String photo = Base64.getEncoder().encodeToString(fixtures.read("s42-overview-edited.jpg"));
    String body = objectMapper.writeValueAsString(Map.of("claimNumber", "S-2026-0042",
        "images", List.of(Map.of("name", "photo2", "fileName", "overview.jpg", "mimeType", "image/jpeg", "content", photo))));
    HttpResponse<String> forensics = send("POST", "/api/forensics", body);
    assertThat(forensics.statusCode()).isEqualTo(200);
    assertThat(objectMapper.readTree(forensics.body()).get("finding").asString()).contains("photo2", "editing");
  }

  private HttpResponse<String> send(String method, String path, String body) throws Exception {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
    if (body != null) {
      request.header("Content-Type", "application/json");
    }
    request.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
    return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
  }
}
