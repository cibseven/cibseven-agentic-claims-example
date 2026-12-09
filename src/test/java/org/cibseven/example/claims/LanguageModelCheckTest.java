package org.cibseven.example.claims;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;

/**
 * The application does not start without a language model. Maven sets key and model for the fake model of the tests;
 * an empty value on the command line takes their place here.
 */
class LanguageModelCheckTest {

  @Test
  void refusesToStartWithoutAKey() {
    assertThatThrownBy(() -> start("--OPENAI_API_KEY=").close())
        .isInstanceOf(IllegalStateException.class)
        .hasMessageStartingWith("OPENAI_API_KEY is not set");
  }

  @Test
  void refusesToStartWithoutAModel() {
    assertThatThrownBy(() -> start("--CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL=").close())
        .isInstanceOf(IllegalStateException.class)
        .hasMessageStartingWith("CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL is not set");
  }

  private static ConfigurableApplicationContext start(String setting) {
    return new SpringApplicationBuilder(ClaimsExampleApplication.class).run(
        "--spring.datasource.url=jdbc:h2:mem:model-check-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1",
        "--server.address=127.0.0.1",
        "--server.port=0",
        "--camunda.bpm.job-execution.enabled=false",
        "--example.simulation.forensics-outage-marker=target/test-forensics-outage-model-check",
        setting);
  }
}
