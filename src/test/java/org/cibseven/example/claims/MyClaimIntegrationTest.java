package org.cibseven.example.claims;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Map;

import org.cibseven.bpm.engine.runtime.ProcessInstance;
import org.cibseven.bpm.engine.task.IdentityLink;
import org.cibseven.bpm.engine.task.Task;
import org.junit.jupiter.api.Test;

/**
 * The customer's own process "My claim" (diagrams/my-claim.bpmn): the claim starts it, it does not hold the claim up,
 * and the customer closes it only after the claim ended.
 */
class MyClaimIntegrationTest extends AbstractCaseTest {

  @Test
  void theClaimStartsMyClaim_whichTheCustomerClosesOnlyAfterTheClaimEnded() throws Exception {
    String key = "IT-MY-S-2026-0043";
    runtimeService.startProcessInstanceByKey("claim-intake", key, Map.of("claimNumber", "S-2026-0043"));
    String pid = waitFor(() -> claimHandling(key)).getId();

    // Same business key, the claim's id and number
    ProcessInstance mine = waitFor(() -> runtimeService.createProcessInstanceQuery().processDefinitionKey("my-claim")
        .processInstanceBusinessKey(key).singleResult());
    assertThat(runtimeService.getVariable(mine.getId(), "caseId")).isEqualTo(pid);
    assertThat(runtimeService.getVariable(mine.getId(), "claimNumber")).isEqualTo("S-2026-0043");
    Task myClaim = taskService.createTaskQuery().processInstanceId(mine.getId()).singleResult();
    assertThat(myClaim.getTaskDefinitionKey()).isEqualTo("myClaim");
    // Only the customers work on it (the candidate group); the claims handlers do not
    assertThat(taskService.getIdentityLinksForTask(myClaim.getId())).extracting(IdentityLink::getGroupId)
        .containsExactly("customers");

    // The claim does not wait for the customer; closing "My claim" while it runs is refused
    assertThatThrownBy(() -> taskService.complete(myClaim.getId())).hasMessageContaining("still being handled");
    complete(waitForTask(pid, "decideCase"), Map.of("decision", "settle", "justification", "All in order."));
    waitForEnd(pid);

    // After the end the customer closes it
    taskService.complete(myClaim.getId());
    assertThat(historyService.createHistoricProcessInstanceQuery().processInstanceId(mine.getId()).singleResult().getState())
        .isEqualTo("COMPLETED");
  }
}
