package org.cibseven.example.claims;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Date;
import java.util.List;

import org.cibseven.bpm.engine.RepositoryService;
import org.cibseven.bpm.engine.RuntimeService;
import org.cibseven.bpm.engine.impl.util.ClockUtil;
import org.cibseven.bpm.engine.repository.DecisionDefinition;
import org.cibseven.bpm.engine.repository.Deployment;
import org.cibseven.bpm.engine.repository.ProcessDefinition;
import org.cibseven.bpm.engine.runtime.ProcessInstance;
import org.cibseven.bpm.model.bpmn.Bpmn;
import org.cibseven.bpm.model.bpmn.BpmnModelInstance;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;

/**
 * The application starts with the embedded engine, deploys the models and protects the REST API. Uses an
 * in-memory database and no job executor, so no case runs and no language model is called.
 */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=jdbc:h2:mem:example-test;DB_CLOSE_DELAY=-1",
    "camunda.bpm.job-execution.enabled=false",
    "example.simulation.forensics-outage-marker=target/test-forensics-outage"
})
class ClaimsExampleApplicationTest {

  @Autowired
  RepositoryService repositoryService;

  @Autowired
  RuntimeService runtimeService;

  @Autowired
  ExampleProperties example;

  @Value("${local.server.port}")
  int port;

  private final HttpClient http = HttpClient.newHttpClient();

  /** Everything in diagrams/, and nothing else: not the control center of Run, not the comparison model. */
  @Test
  void deploysAllModels() {
    assertThat(repositoryService.createProcessDefinitionQuery().latestVersion().list())
        .extracting(ProcessDefinition::getKey)
        .containsExactlyInAnyOrder("claim-intake", "claim-report", "claim-handling", "my-claim");
    assertThat(repositoryService.createDecisionDefinitionQuery().latestVersion().list())
        .extracting(DecisionDefinition::getKey)
        .containsExactly("policy");
  }

  @Test
  void scriptsReadTheEndpointsFromTheExampleBean() {
    // Same access as in the Groovy scripts of the intake model: the bean "example" by name
    BpmnModelInstance model = Bpmn.createExecutableProcess("example-bean-test").camundaHistoryTimeToLive(1)
        .startEvent()
        .scriptTask().scriptFormat("groovy")
        .scriptText("execution.setVariable('urls', example.claimsSystemUrl + ' ' + example.forensicsUrl)")
        .userTask("wait")
        .endEvent()
        .done();
    Deployment deployment = repositoryService.createDeployment().addModelInstance("example-bean-test.bpmn", model)
        .deploy();
    try {
      ProcessInstance instance = runtimeService.startProcessInstanceByKey("example-bean-test");

      assertThat(runtimeService.getVariable(instance.getId(), "urls"))
          .isEqualTo(example.getClaimsSystemUrl() + " " + example.getForensicsUrl());
      assertThat(example.getClaimsSystemUrl()).endsWith("/api/claims-system");
      assertThat(example.getForensicsUrl()).endsWith("/api/forensics");
    } finally {
      repositoryService.deleteDeployment(deployment.getId(), true);
    }
  }

  @Test
  void restApiRequiresAuthentication() throws Exception {
    HttpResponse<String> response = get("/engine-rest/process-definition?key=claim-handling", "demo:demo");
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.body()).contains("\"key\":\"claim-handling\"");

    assertThat(get("/engine-rest/process-definition", null).statusCode()).isEqualTo(401);
    // Not with the demo user: a failed sign-in delays the next one (see the test below)
    assertThat(get("/engine-rest/process-definition", "nobody:wrong").statusCode()).isEqualTo(401);
  }

  /**
   * Failed sign-ins, probed on the engine with its default settings, over REST: a failed attempt delays the next one,
   * also with the right password; after the 10th failed attempt in a row the user stays locked until an administrator
   * unlocks it. /engine-rest/identity/verify answers without authentication, and its
   * failed attempts count. The engine's clock is moved forward instead of waiting out the delays.
   */
  @Test
  void tenFailedSignInsLockAUserUntilAnAdministratorUnlocksIt() throws Exception {
    String user = "lockprobe";
    String right = "the-right-password-of-the-probe";
    HttpResponse<String> created = send("POST", "/engine-rest/user/create", "demo:demo",
        "{\"profile\":{\"id\":\"" + user + "\"},\"credentials\":{\"password\":\"" + right + "\"}}");
    assertThat(created.statusCode()).as(created.body()).isEqualTo(204);
    try {
      assertThat(verify(user, right)).isTrue();
      assertThat(verify(user, "wrong")).isFalse();
      // Delay after a failed attempt: the right password is refused as well
      assertThat(verify(user, right)).isFalse();
      for (int attempt = 2; attempt <= 10; attempt++) {
        moveClock(61);
        assertThat(verify(user, "wrong")).isFalse();
      }
      // Locked for good: a day later the right password is still refused
      moveClock(24 * 3600);
      assertThat(verify(user, right)).isFalse();
      assertThat(send("POST", "/engine-rest/user/" + user + "/unlock", "demo:demo", null).statusCode()).isEqualTo(204);
      assertThat(verify(user, right)).isTrue();
    } finally {
      ClockUtil.reset();
      send("DELETE", "/engine-rest/user/" + user, "demo:demo", null);
    }
  }

  /** POST /identity/verify, without any authentication. */
  private boolean verify(String user, String password) throws Exception {
    HttpResponse<String> response = send("POST", "/engine-rest/identity/verify", null,
        "{\"username\":\"" + user + "\",\"password\":\"" + password + "\"}");
    assertThat(response.statusCode()).isEqualTo(200);
    return response.body().contains("\"authenticated\":true");
  }

  private static void moveClock(long seconds) {
    ClockUtil.setCurrentTime(new Date(ClockUtil.getCurrentTime().getTime() + seconds * 1000));
  }

  @Test
  void overviewPageIsServedAsSeparateFiles() throws Exception {
    HttpResponse<String> page = get("/overview.html", null);
    assertThat(page.statusCode()).isEqualTo(200);
    assertThat(page.body()).contains("lang=\"en\"", "overview.css", "overview.js");
    assertThat(page.body()).doesNotContain("<style");
    assertThat(page.body()).doesNotContain("style=");
    // An inline script is any script tag other than the one external file. A tag with attributes
    // ("<script type=…>") must fail too, not only a bare "<script>".
    assertThat(page.body().replace("<script src=\"overview.js\"></script>", "")).doesNotContain("<script");
    assertThat(get("/overview.css", null).statusCode()).isEqualTo(200);
    assertThat(get("/overview.js", null).statusCode()).isEqualTo(200);
    assertThat(get("/overview.js", null).body()).contains("addEventListener");
  }

  @Test
  void everyResponseCarriesTheSecurityHeaders() throws Exception {
    // The desk, the explanation page and the REST API, also when the API refuses the request
    for (HttpResponse<String> response : List.of(get("/", null), get("/overview.html", null), get("/engine-rest/task", null))) {
      assertThat(response.headers().firstValue("Content-Security-Policy"))
          .hasValue(SecurityHeadersFilter.CONTENT_SECURITY_POLICY);
      assertThat(response.headers().firstValue("X-Content-Type-Options")).hasValue("nosniff");
      assertThat(response.headers().firstValue("X-Frame-Options")).hasValue("DENY");
      assertThat(response.headers().firstValue("Referrer-Policy")).hasValue("no-referrer");
    }
  }

  private HttpResponse<String> get(String path, String credentials) throws Exception {
    return send("GET", path, credentials, null);
  }

  private HttpResponse<String> send(String method, String path, String credentials, String json) throws Exception {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
        .method(method, json == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json));
    if (json != null) {
      request.header("Content-Type", "application/json");
    }
    if (credentials != null) {
      request.header("Authorization",
          "Basic " + Base64.getEncoder().encodeToString(credentials.getBytes(StandardCharsets.UTF_8)));
    }
    return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
  }
}
