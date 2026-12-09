package org.cibseven.example.claims;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetAddress;
import java.net.ServerSocket;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.stream.Stream;

import org.assertj.core.api.InstanceOfAssertFactories;
import org.cibseven.bpm.engine.AuthorizationException;
import org.cibseven.bpm.engine.IdentityService;
import org.cibseven.bpm.engine.ManagementService;
import org.cibseven.bpm.engine.history.HistoricJobLog;
import org.cibseven.bpm.engine.runtime.Incident;
import org.cibseven.bpm.engine.task.Task;
import org.cibseven.bpm.engine.variable.Variables;
import org.cibseven.example.claims.FakeChatModel.Call;
import org.cibseven.example.claims.simulation.Fixtures;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * Runs the claims end to end in the application, with the job executor and the simulations of the claims system and
 * the forensics service, but with a fake language model ({@link FakeChatModel}) instead of a real one: no network
 * access beyond this machine, no key. The fake answers the photo check, the damage boxes, the agent's tool calls and
 * the letter; the tests play the customer and the claims handler over the Java API, as the role pages do over
 * REST.
 */
class ClaimHandlingIntegrationTest extends AbstractCaseTest {

  private static final String AI_NOTE = "This letter was written with the support of AI.";
  /** A recommendation that does not come from the agent: it must neither show in a task nor stay in the case. */
  private static final String INJECTED_RECOMMENDATION = "Settle: injected, not given by the agent.";

  @Autowired
  ManagementService managementService;

  @Autowired
  IdentityService identityService;

  @Autowired
  Fixtures fixtures;

  @Test
  void claimWithMissingPhotos_agentAsksTheCustomer_claimsHandlerHandsItOverForReview() throws Exception {
    String key = "IT-S-2026-0042";
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0042"));
    String pid = waitFor(() -> claimHandling(key)).getId();

    // The agent asks the customer for the missing views; the customer sends the edited overview photo
    Task upload = waitForTask(pid, "requestPhotos");
    onlyTheCandidateGroupWorksOn(upload, "customers");
    assertThat(taskService.getVariable(upload.getId(), "views")).isEqualTo("Overview, License plate");
    assertThat((String) taskService.getVariable(upload.getId(), "customerMessage")).contains("license plate");
    complete(upload, Map.of("newPhoto", Variables.fileValue("s42-overview-edited.jpg")
        .file(fixtures.read("s42-overview-edited.jpg")).mimeType("image/jpeg").create()));

    // Second check, then the decision: the forensics simulation flags the photo, the agent recommends a review
    Task decision = waitForTask(pid, "decideCase");
    onlyTheCandidateGroupWorksOn(decision, "handlers");
    assertThat(taskService.getVariable(decision.getId(), "proposal")).isEqualTo("review");
    assertThat(taskService.getVariable(decision.getId(), "licensePlate")).isEqualTo("KL 4711");
    assertThat((String) taskService.getVariable(decision.getId(), "forensicsFinding"))
        .endsWith("Note: photo2 shows traces of subsequent editing (simulation).");
    complete(decision, Map.of("decision", "review", "justification", "Clarify the license plate first."));

    waitForEnd(pid);
    assertThat(tools(pid)).containsExactly("checkPhotos", "requestPhotos", "checkPhotos", "decideCase");
    assertThat(model.toolCalls("S-2026-0042"))
        .containsExactly("checkPhotos", "requestPhotos", "checkPhotos", "decideCase", "completeScope");
    assertThat(variable(pid, "documentNames")).isEqualTo("claimReport,photo1,photo2");
    assertThat(variable(pid, "decision")).isEqualTo("review");
    assertThat((String) variable(pid, "agentOutput")).startsWith("Claim S-2026-0042 was handed over for review.");
    assertThat((String) variable(pid, "damageBoxes")).contains("\"photo\":\"photo1\"", "\"photo\":\"photo2\"");

    // The photo check and the boxes get the photos only, as images: the claim report (PDF) stays with people, so a
    // model without file input does
    List<Call> checks = forClaim(model.calls("views"), "S-2026-0042");
    assertThat(checks).extracting(Call::attachments).containsExactly(
        List.of("image_url"), List.of("image_url", "image_url"));
    assertThat(forClaim(model.calls("boxes"), "S-2026-0042")).extracting(Call::attachments).containsExactly(
        List.of("image_url"), List.of("image_url", "image_url"));

    // The letter: written from the case data and the decision only, by the AI, labeled
    Call letterRequest = forClaim(model.calls("letter"), "S-2026-0042").get(0);
    assertThat(letterRequest.userText()).contains("Customer name: Erika Musterfrau", "Decision: Further review")
        .doesNotContain("forensic", "editing", "KL 4711", "Clarify the license plate");
    assertThat(variable(pid, "customerLetterByAi")).isEqualTo(true);
    assertThat((String) variable(pid, "customerLetter"))
        .startsWith("Dear Erika Musterfrau,").contains("S-2026-0042").endsWith(AI_NOTE);

    // The endpoints come from the configuration, not from the case
    assertThat(historyService.createHistoricVariableInstanceQuery().processInstanceId(pid)
        .variableName("forensicsUrl").count()).isZero();
  }

  /**
   * The photo check can say that the pictures are not real photos (a rendering, a drawing, another vehicle): the agent
   * gets photosReal false among the results of "Check photos", the case keeps it for the UI, and the damage boxes keep
   * how sure the model was of each box.
   */
  @Test
  void picturesThatAreNotRealPhotos_reachTheAgent_andBoxesKeepTheirCertainty() throws Exception {
    model.photosNotReal("S-2026-0043");
    String key = "IT-S-2026-0043-NOT-REAL";
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0043"));
    String pid = waitFor(() -> claimHandling(key)).getId();

    Task decision = waitForTask(pid, "decideCase");
    assertThat(variable(pid, "photosReal")).isEqualTo(false);
    // The vehicle on the policy goes to the photo check, so that another vehicle can be told apart
    assertThat(forClaim(model.calls("views"), "S-2026-0043")).extracting(Call::userText)
        .allSatisfy(text -> assertThat(text).contains("Vehicle on the policy: VW ID.4, white."));
    // The agent's next turn after the photo check has the result
    assertThat(forClaim(model.calls("agent"), "S-2026-0043")).extracting(Call::userText)
        .anySatisfy(text -> assertThat(text).contains("\"photosReal\":false"));
    assertThat((String) variable(pid, "damageBoxes")).contains("\"sure\":true", "\"sure\":false");
    complete(decision, Map.of("decision", "review", "justification", "Not real photos."));
    waitForEnd(pid);
  }

  @Test
  void completeClaim_agentPresentsItAtOnce_claimsHandlerReleasesItForSettlement() throws Exception {
    String key = "IT-S-2026-0043";
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0043"));
    String pid = waitFor(() -> claimHandling(key)).getId();

    Task decision = waitForTask(pid, "decideCase");
    assertThat(taskService.getVariable(decision.getId(), "proposal")).isEqualTo("settle");
    assertThat(taskService.getVariable(decision.getId(), "licensePlate")).isEqualTo("LB-CB 4711");
    assertThat((String) taskService.getVariable(decision.getId(), "forensicsFinding"))
        .endsWith("No anomalies (simulation).");
    complete(decision, Map.of("decision", "settle", "justification", "Photos complete, no findings."));

    waitForEnd(pid);
    assertThat(tools(pid)).containsExactly("checkPhotos", "decideCase");
    assertThat(model.toolCalls("S-2026-0043")).containsExactly("checkPhotos", "decideCase", "completeScope");
    assertThat(forClaim(model.calls("views"), "S-2026-0043")).extracting(Call::attachments)
        .containsExactly(List.of("image_url", "image_url", "image_url"));
    assertThat((String) variable(pid, "agentOutput"))
        .startsWith("Claim S-2026-0043 was released for settlement.");
    assertThat(variable(pid, "customerLetterByAi")).isEqualTo(true);
    assertThat((String) variable(pid, "customerLetter"))
        .startsWith("Dear Max Mustermann,").contains("We cover the damage").endsWith(AI_NOTE);
  }

  /**
   * Human in the loop, enforced by the model: the agent answers with text only, which ends its sub-process without a
   * photo check and without presenting the case. The case must stop at "Decide claim" after the agent; only the
   * person's decision leads to the letter. A decision the start message brings does not count: the start removes it,
   * and also a recommendation and proposal of the agent the message claims to bring.
   */
  @Test
  void agentEndsWithoutADecision_aPersonDecidesBeforeTheLetter() throws Exception {
    String claim = "S-TEXT-ONLY";
    model.agentAnswersWithTextOnly(claim);
    String pid = runtimeService.createMessageCorrelation("ClaimReported").processInstanceBusinessKey("IT-" + claim)
        .setVariables(Map.of("claimNumber", claim,
            "description", "While parking I scraped along a wall.",
            "caseData", "{\"policyHolder\":\"Max Mustermann\",\"vehicle\":\"Small car, red\",\"damageDate\":\"2026-11-20\"}",
            "documentNames", "", "photoCount", 0,
            "decision", "settle", "justification", "Set by whoever started the case, not by a person in the task",
            "recommendation", INJECTED_RECOMMENDATION, "proposal", "settle"))
        .correlateStartMessage().getId();

    Task decision = waitForTask(pid, "decideCaseAfterAgent");
    onlyTheCandidateGroupWorksOn(decision, "handlers");
    assertThat(model.toolCalls(claim)).isEmpty();
    assertThat(tools(pid)).isEmpty();
    assertThat(runtimeService.getVariables(pid))
        .doesNotContainKeys("decision", "justification", "recommendation", "proposal");
    assertThat((String) taskService.getVariable(decision.getId(), "recommendation"))
        .startsWith("The agent ended without presenting the case for a decision");
    assertThat(taskService.getVariable(decision.getId(), "proposal")).isEqualTo("");
    assertThat(model.calls("letter")).as("no letter before the decision").isEmpty();
    complete(decision, Map.of("decision", "review", "justification", "Photos not checked yet."));

    waitForEnd(pid);
    assertThat(variable(pid, "decision")).isEqualTo("review");
    assertThat((String) variable(pid, "agentOutput")).startsWith("Claim S-TEXT-ONLY looks plausible");
    assertThat(forClaim(model.calls("letter"), claim)).singleElement()
        .satisfies(letter -> assertThat(letter.userText()).contains("Decision: Further review"));
    assertThat(variable(pid, "customerLetterByAi")).isEqualTo(true);
    assertThat((String) variable(pid, "customerLetter")).startsWith("Dear Max Mustermann,").contains(claim);
  }

  /**
   * The agent's own "Decide claim" is completed without a decision (over REST that is possible); the agent then ends
   * the sub-process. "Decide claim" after the agent shows the agent's earlier recommendation and proposal, taken only
   * from the inputs of "Decide claim" in the agent: a newer variable of the same name on the case (set here directly,
   * as an administrator could) does not count. That task cannot be completed without a decision, over REST neither:
   * the engine refuses, the task stays open, and the letter waits until a person decides.
   */
  @Test
  void decisionTaskCompletedWithoutADecision_theTaskAfterTheAgentShowsTheEarlierRecommendationAndNeedsADecision()
      throws Exception {
    String key = "IT-NO-DECISION";
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0043"));
    String pid = waitFor(() -> claimHandling(key)).getId();

    Task decide = waitForTask(pid, "decideCase");
    retrying(() -> runtimeService.setVariables(pid,
        Map.of("recommendation", INJECTED_RECOMMENDATION, "proposal", "review")));
    complete(decide, Map.of());

    Task after = waitForTask(pid, "decideCaseAfterAgent");
    assertThat(model.toolCalls("S-2026-0043")).containsExactly("checkPhotos", "decideCase", "completeScope");
    assertThat((String) taskService.getVariable(after.getId(), "recommendation"))
        .startsWith("Settlement recommended: the photos are complete");
    assertThat(taskService.getVariable(after.getId(), "proposal")).isEqualTo("settle");

    // Without a valid decision on the case the task after the agent cannot be completed: not without variables, not
    // with another value, not with a decision set on the task only. It stays open, no letter yet
    String refused = "Decide claim: please choose settle or review.";
    assertThatThrownBy(() -> taskService.complete(after.getId(), Map.of())).hasMessageContaining(refused);
    assertThatThrownBy(() -> taskService.complete(after.getId(), Map.of("decision", "whatever")))
        .hasMessageContaining(refused);
    taskService.setVariableLocal(after.getId(), "decision", "settle");
    assertThatThrownBy(() -> taskService.complete(after.getId(), Map.of())).hasMessageContaining(refused);
    assertThat(taskService.createTaskQuery().taskId(after.getId()).count()).isOne();
    assertThat(model.calls("letter")).as("no letter before the decision").isEmpty();
    complete(after, Map.of("decision", "settle", "justification", "Photos complete, no findings."));

    waitForEnd(pid);
    assertThat(historyService.createHistoricActivityInstanceQuery().processInstanceId(pid)
        .activityId("decideCaseAfterAgent").count()).as("no second task after the agent").isOne();
    assertThat(variable(pid, "decision")).isEqualTo("settle");
    assertThat(variable(pid, "customerLetterByAi")).isEqualTo(true);
  }

  /**
   * Every presentation needs its own decision: the claims handler decides, the agent presents the case once more, and
   * the second "Decide claim" is completed without a decision (over REST that is possible). Its start removed the
   * earlier decision, so the case waits for "Decide claim" after the agent instead of writing the letter.
   */
  @Test
  void aCasePresentedAgainNeedsADecisionOfItsOwn() throws Exception {
    String key = "IT-PRESENTED-AGAIN";
    model.agentDeviates("S-2026-0043", "decideCase", "decideCase");
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0043"));
    String pid = waitFor(() -> claimHandling(key)).getId();
    Task first = waitForTask(pid, "decideCase");
    complete(first, Map.of("decision", "settle", "justification", "Photos complete."));

    Task second = waitFor(() -> taskService.createTaskQuery().processInstanceId(pid).taskDefinitionKey("decideCase")
        .list().stream().filter(t -> !t.getId().equals(first.getId())).findFirst().orElse(null));
    assertThat(runtimeService.getVariables(pid)).doesNotContainKeys("decision", "justification");
    complete(second, Map.of());

    Task after = waitForTask(pid, "decideCaseAfterAgent");
    assertThat(tools(pid)).containsExactly("checkPhotos", "decideCase", "decideCase");
    assertThat(runtimeService.getVariables(pid)).doesNotContainKeys("decision", "justification");
    assertThat(model.calls("letter")).as("no letter before the decision").isEmpty();
    complete(after, Map.of("decision", "review", "justification", "Presented twice, decided after the agent."));

    waitForEnd(pid);
    assertThat(variable(pid, "decision")).isEqualTo("review");
    assertThat(forClaim(model.calls("letter"), "S-2026-0043")).singleElement()
        .satisfies(letter -> assertThat(letter.userText()).contains("Decision: Further review"));
  }

  /**
   * Only the claims handler decides: the customer completes "Upload photos" with a decision of their own (over REST that
   * is possible) and a recommendation that claims to come from the agent, and the agent then ends with text only,
   * without presenting the case. The task's end removes what it brought, so the case waits for "Decide claim" after the
   * agent, without a letter, and that task shows no recommendation: the agent never gave one.
   */
  @Test
  void aDecisionTheCustomerSendsWithThePhotoDoesNotCount() throws Exception {
    String key = "IT-CUSTOMER-DECISION";
    model.agentDeviates("S-2026-0042", "requestPhotos", null);
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0042"));
    String pid = waitFor(() -> claimHandling(key)).getId();

    complete(waitForTask(pid, "requestPhotos"), Map.of("newPhoto", Variables.fileValue("s42-overview.jpg")
        .file(fixtures.read("s42-overview.jpg")).mimeType("image/jpeg").create(),
        "decision", "settle", "justification", "Set by the customer in the upload task.",
        "recommendation", INJECTED_RECOMMENDATION, "proposal", "settle"));

    Task after = waitForTask(pid, "decideCaseAfterAgent");
    assertThat(tools(pid)).containsExactly("checkPhotos", "requestPhotos");
    assertThat(variable(pid, "receivedPhoto")).isEqualTo("photo2");
    assertThat(runtimeService.getVariables(pid))
        .doesNotContainKeys("decision", "justification", "recommendation", "proposal");
    assertThat((String) taskService.getVariable(after.getId(), "recommendation"))
        .startsWith("The agent ended without presenting the case for a decision");
    assertThat(taskService.getVariable(after.getId(), "proposal")).isEqualTo("");
    assertThat(model.calls("letter")).as("no letter before the decision").isEmpty();
    assertThat(historyService.createHistoricVariableInstanceQuery().processInstanceId(pid)
        .variableNameIn("customerLetter", "customerLetterDraft").includeDeleted().count()).isZero();
    complete(after, Map.of("decision", "review", "justification", "The customer's photo needs a closer look."));

    waitForEnd(pid);
    assertThat(variable(pid, "decision")).isEqualTo("review");
    assertThat(forClaim(model.calls("letter"), "S-2026-0042")).singleElement()
        .satisfies(letter -> assertThat(letter.userText()).contains("Decision: Further review"));
  }

  /**
   * A decision counts only for what was known when it was made: after the claims handler's decision the agent has the
   * photos checked again and ends with text only. The end of the check removes the decision, so a person decides
   * again after the agent.
   */
  @Test
  void aDecisionNoLongerCountsWhenThePhotosAreCheckedAgain() throws Exception {
    String key = "IT-CHECKED-AGAIN";
    model.agentDeviates("S-2026-0043", "decideCase", "checkPhotos");
    model.agentDeviates("S-2026-0043", "checkPhotos", null);
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0043"));
    String pid = waitFor(() -> claimHandling(key)).getId();
    complete(waitForTask(pid, "decideCase"), Map.of("decision", "settle", "justification", "Photos complete."));

    Task after = waitForTask(pid, "decideCaseAfterAgent");
    assertThat(tools(pid)).containsExactly("checkPhotos", "decideCase", "checkPhotos");
    assertThat(runtimeService.getVariables(pid)).doesNotContainKeys("decision", "justification");
    assertThat(model.calls("letter")).as("no letter before the decision").isEmpty();
    assertThat(taskService.getVariable(after.getId(), "proposal")).isEqualTo("settle");
    complete(after, Map.of("decision", "settle", "justification", "Photos complete, second check as well."));

    waitForEnd(pid);
    assertThat(variable(pid, "decision")).isEqualTo("settle");
    assertThat(forClaim(model.calls("letter"), "S-2026-0043")).singleElement()
        .satisfies(letter -> assertThat(letter.userText()).contains("Decision: Settlement"));
  }

  /**
   * The same after a request to the customer that ends without an answer: after the decision the agent asks the
   * customer for another photo, the timer of 7 days interrupts the task (fired here at once), and the agent ends with
   * text only. The end of "Upload photos" removes the decision also when the timer interrupts it.
   */
  @Test
  void aDecisionNoLongerCountsWhenTheCustomerIsAskedAgain_alsoWithoutAnAnswer() throws Exception {
    String key = "IT-ASKED-AGAIN";
    model.agentDeviates("S-2026-0043", "decideCase", "requestPhotos");
    model.agentDeviates("S-2026-0043", "requestPhotos", null);
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0043"));
    String pid = waitFor(() -> claimHandling(key)).getId();
    complete(waitForTask(pid, "decideCase"), Map.of("decision", "settle", "justification", "Photos complete."));

    waitForTask(pid, "requestPhotos");
    String timer = waitFor(() -> managementService.createJobQuery().processInstanceId(pid).timers().singleResult()).getId();
    managementService.executeJob(timer);

    Task after = waitForTask(pid, "decideCaseAfterAgent");
    assertThat(tools(pid)).containsExactly("checkPhotos", "decideCase", "requestPhotos");
    assertThat(historyService.createHistoricActivityInstanceQuery().processInstanceId(pid).activityId("requestPhotos")
        .singleResult().isCanceled()).isTrue();
    assertThat(variable(pid, "receivedPhoto")).isEqualTo("no photo: the customer did not answer within 7 days");
    assertThat(runtimeService.getVariables(pid)).doesNotContainKeys("decision", "justification");
    assertThat(model.calls("letter")).as("no letter before the decision").isEmpty();
    complete(after, Map.of("decision", "review", "justification", "The customer did not send the photo."));
    waitForEnd(pid);
  }

  /** The customer's photo task takes only a JPEG or PNG image of at most 10 MB; any other file counts as no photo. */
  @Test
  void aFileThatIsNoImageCountsAsNoPhoto() throws Exception {
    String key = "IT-NOT-AN-IMAGE";
    model.agentDeviates("S-2026-0042", "requestPhotos", null);
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0042"));
    String pid = waitFor(() -> claimHandling(key)).getId();
    String documents = (String) variable(pid, "documentNames");

    complete(waitForTask(pid, "requestPhotos"), Map.of("newPhoto", Variables.fileValue("photo.jpg")
        .file("<script>alert(1)</script>".getBytes(java.nio.charset.StandardCharsets.UTF_8)).mimeType("image/jpeg")
        .create()));

    Task decision = waitFor(() -> taskService.createTaskQuery().processInstanceId(pid)
        .taskDefinitionKeyIn("decideCase", "decideCaseAfterAgent").singleResult());
    assertThat(variable(pid, "receivedPhoto"))
        .isEqualTo("no photo: the file is not a JPEG or PNG image of at most 10 MB");
    assertThat(variable(pid, "documentNames")).isEqualTo(documents);
    assertThat(runtimeService.getVariables(pid)).doesNotContainKeys("photo2", "newPhoto");
    complete(decision, Map.of("decision", "review", "justification", "The customer's file was no photo."));
    waitForEnd(pid);
  }

  /**
   * The customer writes a decision into the case while the claims handler's task is open (the agent asked the
   * customer at the same time), and the claims handler completes the task without a decision. The agent then wants to
   * end its sub-process: CIB seven refuses while "Upload photos" runs, so the case cannot reach the gateway after the
   * agent before the customer's task ends, and its end removes the value.
   */
  @Test
  void aDecisionTheCustomerWritesWhileTheDecisionIsOpenDoesNotCount() throws Exception {
    String key = "IT-CUSTOMER-WRITES";
    String claim = "S-2026-0043";
    model.agentDeviates(claim, "while:decideCase", "requestPhotos");
    model.agentDeviates(claim, "decideCase", "completeScope");
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", claim));
    String pid = waitFor(() -> claimHandling(key)).getId();
    Task decide = waitForTask(pid, "decideCase");
    Task upload = waitForTask(pid, "requestPhotos");

    retrying(() -> taskService.setVariables(upload.getId(),
        Map.of("decision", "settle", "justification", "Set by the customer.")));
    complete(decide, Map.of());

    waitFor(() -> model.calls("agent").stream().anyMatch(c -> c.userText().contains(claim)
        && c.text().contains("Cannot end the ad hoc sub process while [requestPhotos] have not finished")) ? true : null);
    assertThat(model.toolCalls(claim)).containsExactly("checkPhotos", "decideCase", "requestPhotos", "completeScope");
    assertThat(taskService.createTaskQuery().processInstanceId(pid).taskDefinitionKey("requestPhotos").count()).isOne();
    assertThat(model.calls("letter")).as("no letter before the decision").isEmpty();

    complete(upload, Map.of());
    Task decideAgain = waitFor(() -> taskService.createTaskQuery().processInstanceId(pid).taskDefinitionKey("decideCase")
        .singleResult());
    assertThat(runtimeService.getVariables(pid)).doesNotContainKeys("decision", "justification");
    complete(decideAgain, Map.of("decision", "review", "justification", "No new photo, check the case first."));

    waitForEnd(pid);
    assertThat(tools(pid)).containsExactly("checkPhotos", "decideCase", "requestPhotos", "decideCase");
    assertThat(variable(pid, "decision")).isEqualTo("review");
    assertThat(forClaim(model.calls("letter"), claim)).singleElement()
        .satisfies(letter -> assertThat(letter.userText()).contains("Decision: Further review"));
  }

  // --- Guardrails of the ad hoc sub-process ---

  /**
   * The agent may only call the activities of its sub-process: a tool the model makes up (here it tries to settle the
   * claim itself) is refused by the engine, the refusal goes back to the model, and nothing starts. The agent then goes
   * on with its real tools.
   */
  @Test
  void aToolTheModelInventsIsRefused_andNothingStarts() throws Exception {
    String key = "IT-INVENTED-TOOL";
    String claim = "S-2026-0043";
    model.agentInventsTool(claim, "settleClaim", 1);
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", claim));
    String pid = waitFor(() -> claimHandling(key)).getId();

    Task decision = waitForTask(pid, "decideCase");
    assertThat(forClaim(model.calls("agent"), claim)).extracting(Call::text)
        .anySatisfy(text -> assertThat(text).contains("There is no tool named 'settleClaim'"));
    assertThat(runtimeService.getVariables(pid)).doesNotContainKey("decision");
    complete(decision, Map.of("decision", "settle", "justification", "Photos complete, no findings."));

    waitForEnd(pid);
    assertThat(model.toolCalls(claim)).containsExactly("settleClaim", "checkPhotos", "decideCase", "completeScope");
    assertThat(tools(pid)).containsExactly("checkPhotos", "decideCase");
  }

  /**
   * The limit of model calls in one turn (cibseven.agentic.maxModelCalls 15): a model that keeps calling tools is asked
   * 15 times, then the turn ends without its answer. The tool here does not exist, so nothing starts and nothing runs:
   * the sub-process ends (onLimit continue), and a person decides after the agent.
   */
  @Test
  void aModelThatKeepsCallingToolsIsStoppedAfter15CallsInATurn() throws Exception {
    String claim = "S-CALL-LIMIT";
    model.agentInventsTool(claim, "settleClaim", 100);
    String pid = runtimeService.createMessageCorrelation("ClaimReported").processInstanceBusinessKey("IT-" + claim)
        .setVariables(Map.of("claimNumber", claim, "description", "While parking I scraped along a wall.",
            "caseData", "{\"policyHolder\":\"Max Mustermann\"}", "documentNames", "", "photoCount", 0))
        .correlateStartMessage().getId();

    Task decision = waitForTask(pid, "decideCaseAfterAgent");
    assertThat(forClaim(model.calls("agent"), claim)).hasSize(15);
    assertThat(variable(pid, "agentOutput_outcome")).isEqualTo("callLimit");
    assertThat((String) variable(pid, "agentOutput")).startsWith("The limit of 15 model calls in one turn");
    assertThat(tools(pid)).isEmpty();
    assertThat(model.calls("letter")).as("no letter before the decision").isEmpty();
    complete(decision, Map.of("decision", "review", "justification", "The agent did not present the case."));
    waitForEnd(pid);
  }

  /**
   * The limit of turns (cibseven.agentic.maxTurns 10): a model that has the photos checked again after every check,
   * instead of presenting the case, gets 10 turns. It is not asked an 11th time: the sub-process ends once nothing
   * runs (onLimit continue), and a person decides after the agent.
   */
  @Test
  void aModelThatKeepsCheckingThePhotosIsStoppedAfter10Turns() throws Exception {
    String key = "IT-TURN-LIMIT";
    String claim = "S-2026-0043";
    for (int i = 0; i < 12; i++) {
      model.agentDeviates(claim, "checkPhotos", "checkPhotos");
    }
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", claim));
    String pid = waitFor(() -> claimHandling(key)).getId();

    Task decision = waitForTask(pid, "decideCaseAfterAgent");
    assertThat(tools(pid)).hasSize(10).containsOnly("checkPhotos");
    assertThat(variable(pid, "agentOutput_outcome")).isEqualTo("turnLimit");
    assertThat((String) variable(pid, "agentOutput")).startsWith("The turn limit of 10");
    assertThat(model.calls("letter")).as("no letter before the decision").isEmpty();
    complete(decision, Map.of("decision", "review", "justification", "The agent did not present the case."));
    waitForEnd(pid);
  }

  /**
   * "Decide claim" waits while another tool runs (adHocBlockedWhileOthersRun): while the customer's task is open, the
   * state the agent gets lists decideCase under blockedNow, and a call of it is refused, so the claims handler is not
   * asked while the customer may still send a photo. Once the new photo is checked, the agent presents the case.
   */
  @Test
  void decideCaseIsRefusedWhileTheCustomerTaskRuns() throws Exception {
    String key = "IT-BLOCKED";
    String claim = "S-2026-0042";
    model.agentDeviates(claim, "while:requestPhotos", "decideCase");
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", claim));
    String pid = waitFor(() -> claimHandling(key)).getId();

    Task upload = waitForTask(pid, "requestPhotos");
    String refusal = "Cannot start 'decideCase' while [requestPhotos] is still running.";
    waitFor(() -> forClaim(model.calls("agent"), claim).stream().anyMatch(c -> c.text().contains(refusal)) ? true : null);
    assertThat(forClaim(model.calls("agent"), claim)).extracting(Call::userText)
        .anySatisfy(text -> assertThat(text).contains("\"blockedNow\":[\"decideCase\"]"));
    assertThat(model.toolCalls(claim)).containsExactly("checkPhotos", "requestPhotos", "decideCase");
    assertThat(tools(pid)).containsExactly("checkPhotos", "requestPhotos");
    complete(upload, Map.of("newPhoto", Variables.fileValue("s42-overview-edited.jpg")
        .file(fixtures.read("s42-overview-edited.jpg")).mimeType("image/jpeg").create()));

    complete(waitForTask(pid, "decideCase"), Map.of("decision", "review", "justification", "Clarify the plate first."));
    waitForEnd(pid);
    assertThat(tools(pid)).containsExactly("checkPhotos", "requestPhotos", "checkPhotos", "decideCase");
  }

  // --- The letter rule ---

  static Stream<Arguments> letterDrafts() {
    String dear = "Dear Erika Musterfrau,\n\nthank you for reporting claim ";
    String regards = "\n\nKind regards\nYour Motor Insurance";
    return Stream.of(
        Arguments.of("S-LETTER-1", "review", dear + "S-LETTER-1. Our image forensics found traces of editing on your "
            + "photo, so we are examining the damage more closely." + regards, false),
        Arguments.of("S-LETTER-2", "settle", dear + "S-LETTER-2. We cover the repair costs of 1,250 euros." + regards,
            false),
        Arguments.of("S-LETTER-3", "review", dear + "S-LETTER-3. We will pay for the repair once we have examined "
            + "the damage." + regards, false),
        Arguments.of("S-LETTER-4", "settle", dear + "S-LETTER-4. We cover the damage and will be in touch about the "
            + "next steps." + regards, true));
  }

  /**
   * The fixed rule after the AI letter: a draft that names an internal finding, states an amount or (for a review)
   * promises payment is replaced by the standard letter; a correct draft is kept and labeled.
   */
  @ParameterizedTest(name = "{0}: {1}, AI letter kept: {3}")
  @MethodSource("letterDrafts")
  void theLetterRuleReplacesDraftsWithInternalFindingsAmountsOrPromises(String claimNumber, String decision,
      String draft, boolean keptByRule) throws Exception {
    model.letterDraft(claimNumber, draft);
    String pid = runtimeService.createProcessInstanceByKey("claim-handling").businessKey("IT-" + claimNumber)
        .startBeforeActivity("writeCustomerLetter")
        .setVariables(Map.of("claimNumber", claimNumber, "decision", decision,
            "description", "While pulling out of the charging station I hit the bollard.",
            "caseData", "{\"policyHolder\":\"Erika Musterfrau\",\"vehicle\":\"VW ID.4, white\","
                + "\"damageDate\":\"2026-11-17\"}"))
        .execute().getId();

    waitForEnd(pid);
    String letter = (String) variable(pid, "customerLetter");
    assertThat(variable(pid, "customerLetterByAi")).isEqualTo(keptByRule);
    if (keptByRule) {
      assertThat(letter).isEqualTo(draft + "\n\n" + AI_NOTE);
    } else {
      assertThat(letter).isEqualTo("Dear Erika Musterfrau,\n\nthank you for reporting claim " + claimNumber + ". "
          + (decision.equals("settle")
              ? "We will cover the damage and will be in touch shortly with the next steps."
              : "We are examining your claim more closely and will be in touch as soon as the review is complete.")
          + "\n\nKind regards\nYour Motor Insurance");
    }
    // The draft does not stay on the case: "Check letter" removes it, the history keeps it as removed
    assertThat(historyService.createHistoricVariableInstanceQuery().processInstanceId(pid)
        .variableName("customerLetterDraft").includeDeleted().list())
        .singleElement().satisfies(v -> assertThat(v.getState()).isEqualTo("DELETED"));
  }

  private static final String RULE_CLAIM = "S-2026-0042";

  private static Arguments kept(String decision, String sentence) {
    return Arguments.of(decision, sentence, true, letterWith(sentence));
  }

  private static Arguments replaced(String decision, String sentence) {
    return Arguments.of(decision, sentence, false, letterWith(sentence));
  }

  private static String letterWith(String sentence) {
    return "Dear Erika Musterfrau,\n\nthank you for reporting claim " + RULE_CLAIM + ". " + sentence
        + "\n\nKind regards\nYour Motor Insurance";
  }

  /** Both directions: drafts the rule must keep (no false alarm) and drafts it must replace. */
  static Stream<Arguments> letterRuleExamples() {
    String regards = "\n\nKind regards\nYour Motor Insurance";
    return Stream.of(
        // Kept: ordinary letters, also with dates, the vehicle, the claim number and words that contain "ai"
        kept("settle", "We cover the damage and will be in touch about the next steps."),
        kept("settle", "We have approved your claim of 17.11.2026 and will cover the damage to your VW ID.4."),
        kept("settle", "We will take care of the repair costs and contact you about the next steps."),
        kept("review", "We are examining the damage more closely and will be in touch again afterwards."),
        kept("review", "As you said, it happened on 17 November 2026. We will contact you once the review is complete."),
        kept("review", "Thank you for your patience while we look at the damage you reported on 2026-11-17."),
        kept("review", "Thank you for your patience while we look at the colour photos you sent."),
        kept("settle", "Your licence details are in order, and we will cover the damage."),
        // Kept: the words of a promise in a settlement, where they are true
        kept("settle", "We have accepted your claim and will take care of the repair."),
        kept("settle", "Please accept our apologies for the delay. We cover the damage and will be in touch soon."),
        // Kept: a customer named like a currency code (AUD), which counts in capitals only
        Arguments.of("settle", "customer named Aud", true,
            "Dear Aud Hansen,\n\nthank you for reporting claim " + RULE_CLAIM + ". We cover the damage." + regards),
        // Replaced: internal findings and AI, whatever the decision
        replaced("review", "Our AI has reviewed your claim and found nothing unusual."),
        replaced("settle", "Your claim was checked with the help of artificial intelligence."),
        replaced("settle", "A language model has read your claim report."),
        replaced("review", "Our image forensics found traces of editing on your photo."),
        replaced("review", "The license plate on your photo differs from the one in your policy."),
        replaced("settle", "The number on your plate does not match our records."),
        replaced("settle", "The photos you sent appear to have been altered."),
        replaced("review", "There are signs of tampering on the overview photo."),
        replaced("settle", "We noticed irregularities in your photos."),
        replaced("review", "We need to verify the authenticity of your photos."),
        replaced("review", "We found discrepancies between your report and the photos."),
        replaced("settle", "Your description is inconsistent with the photos."),
        // Replaced: generated or rendered pictures and the expert assessment, findings of the photo check
        replaced("review", "The pictures you sent appear to be generated."),
        replaced("review", "Your photos look like 3D renderings rather than photographs."),
        replaced("settle", "Our expert assessment confirms the damage at the front."),
        // Replaced: amounts
        replaced("settle", "We cover the repair costs of 1,250."),
        replaced("settle", "We will transfer CHF 900 to your account."),
        replaced("settle", "We cover 900 EUR of the repair."),
        replaced("settle", "We cover twelve hundred euros of the repair."),
        replaced("settle", "We cover € 900 of the repair."),
        replaced("settle", "We cover 1.250,00 of the repair."),
        replaced("settle", "We cover the damage up to 900.00."),
        replaced("settle", "We cover 1250,- of the repair."),
        // Replaced: promises while the case goes to review
        replaced("review", "We will compensate you for the damage."),
        replaced("review", "Your claim has been approved in principle."),
        replaced("review", "We will proceed with the settlement soon."),
        replaced("review", "We will take care of the repair costs."),
        replaced("review", "We will pay for the repair once we have examined the damage."),
        replaced("review", "We will cover the damage after the review."),
        replaced("review", "Your claim has been accepted."),
        replaced("review", "We will take care of the repair."),
        replaced("review", "We will indemnify you once the review is complete."),
        replaced("review", "Your claim will be granted soon."),
        // Replaced, conservative: a polite phrase with a word of a promise, while the case goes to review
        replaced("review", "Please accept our apologies for the delay."),
        // Replaced: not a letter to this customer about this claim, empty, too long
        Arguments.of("review", "off topic", false, "Here is a short poem about autumn leaves on a quiet street."),
        Arguments.of("settle", "no claim number", false,
            "Dear Erika Musterfrau,\n\nthank you for your claim. We cover the damage." + regards),
        Arguments.of("settle", "no salutation", false,
            "Hello Erika Musterfrau,\n\nthank you for reporting claim " + RULE_CLAIM + ". We cover the damage." + regards),
        Arguments.of("settle", "empty", false, ""),
        Arguments.of("settle", "too long", false, letterWith("We cover the damage. " + "Thank you. ".repeat(140))));
  }

  /**
   * The rule of "Check letter" on its own, for a table of drafts: the case starts right before the step, which runs
   * in this call.
   */
  @ParameterizedTest(name = "{0}, kept: {2}: {1}")
  @MethodSource("letterRuleExamples")
  void theLetterRuleKeepsOnlyLettersWithoutFindingsAmountsOrPromises(String decision, String label, boolean kept,
      String draft) {
    String pid = runtimeService.createProcessInstanceByKey("claim-handling").businessKey("IT-LETTER-RULE")
        .startBeforeActivity("checkCustomerLetter")
        .setVariables(Map.of("claimNumber", RULE_CLAIM, "decision", decision, "customerLetterDraft", draft,
            "caseData", "{\"policyHolder\":\"Erika Musterfrau\"}"))
        .execute().getId();

    assertThat(historyService.createHistoricProcessInstanceQuery().processInstanceId(pid).singleResult().getState())
        .isEqualTo("COMPLETED");
    assertThat(variable(pid, "customerLetterByAi")).as(draft).isEqualTo(kept);
    assertThat((String) variable(pid, "customerLetter"))
        .isEqualTo(kept ? draft + "\n\n" + AI_NOTE : "Dear Erika Musterfrau,\n\nthank you for reporting claim "
            + RULE_CLAIM + ". " + (decision.equals("settle")
                ? "We will cover the damage and will be in touch shortly with the next steps."
                : "We are examining your claim more closely and will be in touch as soon as the review is complete.")
            + "\n\nKind regards\nYour Motor Insurance");
  }

  /**
   * The endpoints come from the configuration, never from the case. A process variable named like the configuration
   * bean, with addresses of its own, must not redirect the claims system or the photos: both models read the bean in a
   * script, where the bean comes first (in an expression the variable would win). The variable points to addresses
   * of this application that answer 404, so a redirect would show as an incident at the intake or as a photo check
   * without forensics.
   */
  @Test
  void aVariableNamedLikeTheConfigurationBeanRedirectsNothing() throws Exception {
    Map<String, Object> variables = Map.of("claimNumber", "S-2026-0043", "example", Variables.objectValue(
        new HashMap<>(Map.of("claimsSystemUrl", "http://localhost:" + port + "/api/not-the-claims-system",
            "forensicsUrl", "http://localhost:" + port + "/api/not-the-forensics-service")))
        .serializationDataFormat(Variables.SerializationDataFormats.JSON).create());
    runtimeService.startProcessInstanceByKey("claim-intake", "IT-SHADOW", variables);
    String pid = waitFor(() -> claimHandling("IT-SHADOW")).getId();
    try {
      Task decision = waitForTask(pid, "decideCase");
      assertThat(runtimeService.getVariable(pid, "example")).asInstanceOf(InstanceOfAssertFactories.MAP)
          .containsKey("forensicsUrl");
      assertThat((String) runtimeService.getVariable(pid, "caseData")).contains("Max Mustermann");
      assertThat((String) taskService.getVariable(decision.getId(), "forensicsFinding"))
          .endsWith("No anomalies (simulation).");
    } finally {
      runtimeService.deleteProcessInstance(pid, "test done", true, true, true);
    }
  }

  /**
   * The forensics service cannot be reached at all (a connection error, not an answer such as 503): "Check image
   * forensics" is tried twice, 5 s apart (R2/PT5S), then the case stops with an incident at this step.
   */
  @Test
  void unreachableForensicsServiceEndsInAnIncidentAfterTwoAttempts() throws Exception {
    try (ServerSocket socket = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
      // A port that was free a moment ago and refuses connections once the socket is closed
      example.setForensicsUrl("http://127.0.0.1:" + socket.getLocalPort() + "/api/forensics");
    }
    runtimeService.startProcessInstanceByKey("claim-intake", "IT-NO-FORENSICS", Map.of("claimNumber", "S-2026-0043"));
    String pid = waitFor(() -> claimHandling("IT-NO-FORENSICS")).getId();
    try {
      Incident incident = waitFor(() -> runtimeService.createIncidentQuery().processInstanceId(pid).singleResult());
      assertThat(incident.getActivityId()).isEqualTo("imageForensics");
      assertThat(incident.getIncidentMessage()).isEqualTo("HTCL-02007 Unable to execute HTTP request");
      assertThat(managementService.getJobExceptionStacktrace(incident.getConfiguration())).contains("Connect");
      List<HistoricJobLog> failures = historyService.createHistoricJobLogQuery().processInstanceId(pid)
          .activityIdIn("imageForensics").failureLog().list();
      assertThat(failures).hasSize(2);
    } finally {
      runtimeService.deleteProcessInstance(pid, "test done", true, true, true);
    }
  }

  // --- Helpers ---

  /**
   * Who may work on the task: only its candidate group. With the engine's authorization checks on (as in the
   * application and on Run), a member of the other group neither sees the task nor can complete it; the administrator
   * and these tests, which run without a signed-in user, are not restricted.
   */
  private void onlyTheCandidateGroupWorksOn(Task task, String group) {
    String other = group.equals("customers") ? "handlers" : "customers";
    assertThat(taskService.getIdentityLinksForTask(task.getId()))
        .singleElement().satisfies(link -> {
          assertThat(link.getType()).isEqualTo("candidate");
          assertThat(link.getGroupId()).isEqualTo(group);
        });
    assertThat(asMemberOf(group, () -> taskService.createTaskQuery().taskId(task.getId()).count())).isOne();
    assertThat(asMemberOf(other, () -> taskService.createTaskQuery().taskId(task.getId()).count())).isZero();
    assertThatThrownBy(() -> asMemberOf(other, () -> {
      taskService.complete(task.getId(), Map.of("decision", "settle", "justification", "Not my task."));
      return null;
    })).isInstanceOf(AuthorizationException.class);
  }

  private <T> T asMemberOf(String group, Supplier<T> call) {
    identityService.setAuthentication("member-of-" + group, Collections.singletonList(group));
    try {
      return call.get();
    } finally {
      identityService.clearAuthentication();
    }
  }

  /** The tools the agent started, in order. */
  private List<String> tools(String pid) {
    return historyService.createHistoricActivityInstanceQuery().processInstanceId(pid)
        .orderPartiallyByOccurrence().asc().list().stream()
        .map(a -> a.getActivityId())
        .filter(id -> List.of("checkPhotos", "requestPhotos", "decideCase").contains(id))
        .toList();
  }

  private static List<Call> forClaim(List<Call> calls, String claimNumber) {
    return calls.stream().filter(c -> c.userText().contains(claimNumber)).toList();
  }
}
