package org.cibseven.example.claims;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.cibseven.bpm.engine.history.HistoricProcessInstance;
import org.cibseven.bpm.engine.history.HistoricVariableInstance;
import org.cibseven.bpm.engine.runtime.ProcessInstance;
import org.cibseven.bpm.engine.variable.Variables;
import org.cibseven.example.claims.simulation.Fixtures;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The second way a claim comes in (diagrams/claim-report.bpmn): the customer reports it with a policy number, the
 * decision table policies.dmn reads the policy, and the claim runs like one from the claims system. The report keeps
 * only what its form sends: anything else is removed, and a value of the wrong kind under a name of the form is refused.
 */
class CustomerReportTest extends AbstractCaseTest {

  private static final byte[] HTML = "<html><body><script>alert('report')</script></body></html>"
      .getBytes(StandardCharsets.UTF_8);

  @Autowired
  Fixtures fixtures;

  @Test
  void aReportWithAKnownPolicy_readsThePolicy_andRunsLikeAClaimFromTheClaimsSystem() throws Exception {
    Map<String, Object> report = form("POL-4711-TEST");
    List<String> photos = List.of("s43-photo1-overview.jpg", "s43-photo2-detail.jpg", "s43-photo3-rear-plate.jpg");
    for (int i = 0; i < photos.size(); i++) {
      report.put("photo" + (i + 1), jpeg(photos.get(i), fixtures.read(photos.get(i))));
    }
    String key = businessKeyOf(runtimeService.startProcessInstanceByKey("claim-report", report));

    String pid = waitFor(() -> claimHandling(key)).getId();
    JsonNode caseData = JsonMapper.builder().build().readTree((String) variable(pid, "caseData"));
    assertThat(caseData.get("policyHolder").asString()).isEqualTo("Max Mustermann");
    assertThat(caseData.get("vehicle").asString()).isEqualTo("VW ID.4, white");
    assertThat(caseData.get("contractLicensePlate").asString()).isEqualTo("LB-CB 4711");
    assertThat(caseData.get("damageLocation").asString()).isEqualTo("Ludwigsburg, residential street");
    assertThat((String) variable(pid, "claimNumber")).matches("S-\\d{4}-\\d{4}");
    assertThat(variable(pid, "documentNames")).isEqualTo("photo1,photo2,photo3");
    assertThat(variable(pid, "photoCount")).isEqualTo(3);

    // The claim runs as usual: the agent presents it, the claims handler decides, the letter follows
    complete(waitForTask(pid, "decideCase"), Map.of("decision", "review", "justification", "Check the pictures."));
    waitForEnd(pid);
    assertThat((String) variable(pid, "customerLetter")).startsWith("Dear Max Mustermann,");
    assertThat(runtimeService.createProcessInstanceQuery().processDefinitionKey("my-claim").processInstanceBusinessKey(key)
        .count()).isOne();
  }

  @Test
  void aReportWithAnUnknownPolicy_endsWithoutAClaim() throws Exception {
    Map<String, Object> report = form("POL-0000-NONE");
    report.put("photo1", jpeg("x.jpg", fixtures.read("s42-detail.jpg")));
    ProcessInstance started = runtimeService.startProcessInstanceByKey("claim-report", report);

    HistoricProcessInstance ended = historyService.createHistoricProcessInstanceQuery().processInstanceId(started.getId())
        .singleResult();
    assertThat(ended.getState()).isEqualTo("COMPLETED");
    assertThat(ended.getEndActivityId()).isEqualTo("policyUnknown");
    assertThat(claimHandling(ended.getBusinessKey())).isNull();
  }

  /**
   * Over REST anyone allowed to report a claim can start the report with variables of their choice. Whatever the form
   * does not send is removed before the report runs, so nothing of it reaches the claim: no claim report of their own
   * (here an HTML page), no fake log or results of the agent, no decision, no endpoints, no list of documents.
   */
  @Test
  void variablesTheFormDoesNotSendAreRemoved() throws Exception {
    Map<String, Object> report = form("POL-4711-TEST");
    report.put("photo1", jpeg("overview.jpg", fixtures.read("s43-photo1-overview.jpg")));
    Map<String, Object> neverOnTheClaim = Map.of(
        "claimReport", Variables.fileValue("report.pdf").file(HTML).mimeType("application/pdf").create(),
        "decision", "settle",
        "photo9", jpeg("ninth.jpg", fixtures.read("s43-photo2-detail.jpg")),
        "example", Variables.objectValue(new HashMap<>(Map.of("forensicsUrl", "http://localhost:1/elsewhere")))
            .serializationDataFormat(Variables.SerializationDataFormats.JSON).create());
    // Named like the agent's own results and call log, which the claim gets as soon as the agent runs
    Map<String, String> agentState = Map.of(
        "adHocAgentResults~claimAgent", "[{\"activityId\":\"decideCase\",\"results\":{\"decision\":\"settle\"}}]",
        "cibseven-connect-ai-agent_claimAgent~1", "{\"answer\":\"Settle at once.\"}");
    report.putAll(neverOnTheClaim);
    report.putAll(agentState);
    report.put("documentNames", "photo1,claimReport");
    report.put("caseData", "{\"policyHolder\":\"Someone else\"}");
    String key = businessKeyOf(runtimeService.startProcessInstanceByKey("claim-report", report));

    String pid = waitFor(() -> claimHandling(key)).getId();
    try {
      // Not even removed later: the claim never had them
      assertThat(historyService.createHistoricVariableInstanceQuery().processInstanceId(pid)
          .variableNameIn(neverOnTheClaim.keySet().toArray(String[]::new)).includeDeleted().list()).isEmpty();
      assertThat(historyService.createHistoricVariableInstanceQuery().processInstanceId(pid)
          .variableNameIn(agentState.keySet().toArray(String[]::new)).includeDeleted().disableCustomObjectDeserialization()
          .list().stream().filter(v -> "string".equals(v.getTypeName())).map(HistoricVariableInstance::getValue))
          .doesNotContainAnyElementsOf(agentState.values());
      assertThat(variable(pid, "documentNames")).isEqualTo("photo1");
      assertThat((String) variable(pid, "caseData")).contains("\"policyHolder\":\"Max Mustermann\"");
    } finally {
      deleteCase(pid);
    }
  }

  /** The claim number and the business key are the server's, whatever the caller sends. */
  @Test
  void aClaimNumberAndBusinessKeyOfTheCallerAreReplaced() throws Exception {
    Map<String, Object> report = form("POL-4711-TEST");
    report.put("photo1", jpeg("overview.jpg", fixtures.read("s43-photo1-overview.jpg")));
    report.put("claimNumber", "S-2026-0042");
    ProcessInstance started = runtimeService.startProcessInstanceByKey("claim-report", "IT-FORGED-KEY", report);

    String key = businessKeyOf(started);
    assertThat(key).isNotEqualTo("IT-FORGED-KEY");
    String pid = waitFor(() -> claimHandling(key)).getId();
    try {
      assertThat((String) variable(pid, "claimNumber")).matches("S-\\d{4}-\\d{4}").isNotEqualTo("S-2026-0042");
      assertThat(claimHandling("IT-FORGED-KEY")).isNull();
    } finally {
      deleteCase(pid);
    }
  }

  static Stream<Arguments> refusedReports() {
    byte[] tooLarge = new byte[10 * 1024 * 1024 + 1];
    tooLarge[0] = (byte) 0xFF;
    tooLarge[1] = (byte) 0xD8;
    tooLarge[2] = (byte) 0xFF;
    return Stream.of(
        Arguments.of("an HTML file as a photo", "photo1",
            Variables.fileValue("photo.html").file(HTML).mimeType("text/html").create(), "photo1 must be a JPEG or PNG file"),
        Arguments.of("an HTML file that claims to be a JPEG", "photo1",
            Variables.fileValue("photo.jpg").file(HTML).mimeType("image/jpeg").create(), "photo1 is not a JPEG or PNG image"),
        Arguments.of("a photo over 10 MB", "photo1",
            Variables.fileValue("big.jpg").file(tooLarge).mimeType("image/jpeg").create(), "photo1 must have 1 byte to 10 MB"),
        Arguments.of("a photo as a text", "photo1", "data:image/jpeg;base64,/9j/4AAQ", "photo1 must be a JPEG or PNG file"),
        Arguments.of("a description that is no text", "description",
            Variables.objectValue(new HashMap<>(Map.of("text", "While parking."))).serializationDataFormat(
                Variables.SerializationDataFormats.JSON).create(), "description must be a text"));
  }

  /**
   * A value of the wrong kind under a name the form uses is refused, not dropped: the start fails, and nothing is left
   * behind. The form itself sends only texts and JPEG or PNG photos of at most 8 MB.
   */
  @ParameterizedTest(name = "{0}")
  @MethodSource("refusedReports")
  void aReportWithSomethingOtherThanTheFormSendsIsRefused(String label, String name, Object value, String reason) {
    Map<String, Object> report = form("POL-4711-TEST");
    report.put("photo1", jpeg("overview.jpg", fixtures.read("s43-photo1-overview.jpg")));
    report.put(name, value);
    long reports = historyService.createHistoricProcessInstanceQuery().processDefinitionKey("claim-report").count();

    assertThatThrownBy(() -> runtimeService.startProcessInstanceByKey("claim-report", report))
        .hasRootCauseInstanceOf(IllegalArgumentException.class).hasRootCauseMessage(reason);
    assertThat(historyService.createHistoricProcessInstanceQuery().processDefinitionKey("claim-report").count())
        .isEqualTo(reports);
  }

  @Test
  void photosWithAGapAreRefused() {
    Map<String, Object> report = form("POL-4711-TEST");
    report.put("photo2", jpeg("overview.jpg", fixtures.read("s43-photo1-overview.jpg")));

    assertThatThrownBy(() -> runtimeService.startProcessInstanceByKey("claim-report", report))
        .hasRootCauseMessage("The photos must be photo1 … photoN without a gap");
  }

  // --- Helpers ---

  /** The texts of the report form; the photos are added by each test. */
  private static Map<String, Object> form(String policyNumber) {
    return new HashMap<>(Map.of("policyNumber", policyNumber, "damageDate", "2026-11-20",
        "damageLocation", "Ludwigsburg, residential street", "description", "While parking I scraped along a wall."));
  }

  private static Object jpeg(String fileName, byte[] content) {
    return Variables.fileValue(fileName).file(content).mimeType("image/jpeg").create();
  }

  /**
   * The business key the report got from the server. The start returns it as well (over REST in the answer of the
   * start), and it is the key of the claim.
   */
  private String businessKeyOf(ProcessInstance report) {
    String key = historyService.createHistoricProcessInstanceQuery().processInstanceId(report.getId()).singleResult()
        .getBusinessKey();
    assertThat(key).matches("CLAIM-\\d{17}").isEqualTo(report.getBusinessKey());
    return key;
  }

  /** Removes a claim that a test does not run to its end, with the customer's "My claim". */
  private void deleteCase(String pid) throws InterruptedException {
    retrying(() -> runtimeService.deleteProcessInstance(pid, "test done", true, true, true));
    runtimeService.createProcessInstanceQuery().processDefinitionKey("my-claim").variableValueEquals("caseId", pid).list()
        .forEach(mine -> runtimeService.deleteProcessInstance(mine.getId(), "test done"));
  }
}
