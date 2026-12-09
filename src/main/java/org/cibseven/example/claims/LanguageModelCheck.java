package org.cibseven.example.claims;

import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/**
 * Refuses to start without a language model: the example runs only with a real one. The AI agent connector reads
 * OPENAI_BASE_URL, OPENAI_API_KEY and CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL from the environment; the tests set them
 * for their fake model (pom.xml).
 */
// Not in the profile "simulations": there is no engine then
@Profile("!simulations")
@Component
class LanguageModelCheck implements SmartInitializingSingleton {

  private final Environment environment;

  LanguageModelCheck(Environment environment) {
    this.environment = environment;
  }

  @Override
  public void afterSingletonsInstantiated() {
    for (String name : new String[] {"OPENAI_API_KEY", "CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL"}) {
      if (!StringUtils.hasText(environment.getProperty(name))) {
        throw new IllegalStateException(name + " is not set. This example runs only with a real language model: set "
            + "OPENAI_BASE_URL, OPENAI_API_KEY and CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL (docs/embedded-engine.md).");
      }
    }
  }
}
