package org.cibseven.example.claims;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import org.cibseven.bpm.engine.HistoryService;
import org.cibseven.bpm.engine.OptimisticLockingException;
import org.cibseven.bpm.engine.ProcessEnginePersistenceException;
import org.cibseven.bpm.engine.RuntimeService;
import org.cibseven.bpm.engine.TaskService;
import org.cibseven.bpm.engine.history.HistoricProcessInstance;
import org.cibseven.bpm.engine.history.HistoricVariableInstance;
import org.cibseven.bpm.engine.task.Task;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.TestInfo;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;

/**
 * What the tests that run claims share: one application context with the job executor and the simulations of the
 * claims system and the forensics service, the fake language model ({@link FakeChatModel}) instead of a real one, and
 * helpers that wait for the cases and act like a person over the Java API.
 */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=jdbc:h2:mem:example-it;DB_CLOSE_DELAY=-1",
    // Pick up the jobs of the cases quickly
    "camunda.bpm.job-execution.wait-time-in-millis=200",
    "camunda.bpm.job-execution.max-wait=1000",
    "example.simulation.forensics-outage-marker=target/test-forensics-outage-it"
})
abstract class AbstractCaseTest {

  static final Duration TIMEOUT = Duration.ofSeconds(90);

  static FakeChatModel model;

  @Autowired
  RuntimeService runtimeService;

  @Autowired
  HistoryService historyService;

  @Autowired
  TaskService taskService;

  @Autowired
  ExampleProperties example;

  @Value("${local.server.port}")
  int port;

  /** One fake per test class; its requests and answers go to target/fake-model/&lt;class&gt;/. */
  @BeforeAll
  static void startFakeModel(TestInfo testClass) throws Exception {
    model = FakeChatModel.start(Path.of("target", "fake-model", testClass.getTestClass().orElseThrow().getSimpleName()));
  }

  @AfterAll
  static void stopFakeModel() {
    model.close();
  }

  /** Forgets the calls of earlier tests; the simulations run in this application, on the random port of the test. */
  @BeforeEach
  void pointTheModelsAtThisApplication() {
    model.reset();
    example.setClaimsSystemUrl("http://localhost:" + port + "/api/claims-system");
    example.setForensicsUrl("http://localhost:" + port + "/api/forensics");
  }

  @AfterEach
  void theFakeModelCouldAnswerEveryRequest() {
    assertThat(model.failures()).isEmpty();
  }

  /** The claim case (claim-handling) with this business key, once it has started. */
  HistoricProcessInstance claimHandling(String businessKey) {
    return historyService.createHistoricProcessInstanceQuery().processDefinitionKey("claim-handling")
        .processInstanceBusinessKey(businessKey).singleResult();
  }

  Task waitForTask(String pid, String taskDefinitionKey) throws InterruptedException {
    return waitFor(() -> {
      assertThat(runtimeService.createIncidentQuery().processInstanceId(pid).list()).isEmpty();
      return taskService.createTaskQuery().processInstanceId(pid).taskDefinitionKey(taskDefinitionKey).singleResult();
    });
  }

  void waitForEnd(String pid) throws InterruptedException {
    waitFor(() -> {
      assertThat(runtimeService.createIncidentQuery().processInstanceId(pid).list()).isEmpty();
      HistoricProcessInstance instance = historyService.createHistoricProcessInstanceQuery().processInstanceId(pid)
          .singleResult();
      return "COMPLETED".equals(instance.getState()) ? instance : null;
    });
  }

  /** Completes a task like a person; tries again while the agent's turn still writes to the same execution. */
  void complete(Task task, Map<String, Object> variables) throws InterruptedException {
    retrying(() -> taskService.complete(task.getId(), variables));
  }

  /**
   * The value of a variable of the case itself (not of one of its activities), from the history. The query leaves out
   * removed variables (state DELETED) unless it is asked to include them.
   */
  Object variable(String pid, String name) {
    List<HistoricVariableInstance> values = historyService.createHistoricVariableInstanceQuery()
        .processInstanceId(pid).variableName(name).list().stream()
        .filter(v -> pid.equals(v.getActivityInstanceId()))
        .toList();
    assertThat(values).as("variable " + name + " of the case").hasSize(1);
    return values.get(0).getValue();
  }

  /**
   * Runs a call of a person; tries again while the agent's turn still writes to the same execution: an optimistic lock,
   * or (deleting a claim) a variable the job executor added to an execution in the same moment.
   */
  static void retrying(Runnable call) throws InterruptedException {
    for (int attempt = 1; ; attempt++) {
      try {
        call.run();
        return;
      } catch (OptimisticLockingException | ProcessEnginePersistenceException e) {
        if (attempt == 10) {
          throw e;
        }
        Thread.sleep(300);
      }
    }
  }

  static <T> T waitFor(Supplier<T> query) throws InterruptedException {
    long until = System.nanoTime() + TIMEOUT.toNanos();
    while (System.nanoTime() < until) {
      T value = query.get();
      if (value != null) {
        return value;
      }
      Thread.sleep(200);
    }
    throw new AssertionError("Nothing after " + TIMEOUT.toSeconds() + " s");
  }
}
