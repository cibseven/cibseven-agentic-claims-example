package org.cibseven.example.claims;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.File;

import org.cibseven.bpm.model.bpmn.Bpmn;
import org.cibseven.bpm.model.bpmn.BpmnModelInstance;
import org.cibseven.bpm.model.bpmn.instance.ScriptTask;
import org.junit.jupiter.api.Test;

/**
 * The comparison model without an agent (docs/how-it-works/comparison/, not deployed) says that "Check letter" is the same rule as
 * in the model with the agent: it is the same script.
 */
class ComparisonModelTest {

  @Test
  void theModelWithoutAnAgentChecksTheLetterWithTheSameRule() {
    assertThat(letterRule("docs/how-it-works/comparison/claim-handling-without-agent.bpmn"))
        .isEqualTo(letterRule("diagrams/claim-handling.bpmn"))
        .contains("def internalFindings", "def amounts", "def promises");
  }

  /** The script of "Check letter"; the tests run in the project directory. */
  private static String letterRule(String file) {
    BpmnModelInstance model = Bpmn.readModelFromFile(new File(file));
    ScriptTask check = model.getModelElementById("checkCustomerLetter");
    return check.getScript().getTextContent();
  }
}
