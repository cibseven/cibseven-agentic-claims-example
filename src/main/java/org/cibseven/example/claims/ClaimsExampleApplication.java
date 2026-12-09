package org.cibseven.example.claims;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Agentic claim handling with an embedded CIB seven engine: deploys the models from {@code diagrams/}, serves the
 * engine REST API under {@code /engine-rest} (HTTP Basic) and simulates the claims system and the image forensics
 * service the models call.
 */
@SpringBootApplication
public class ClaimsExampleApplication {

  public static void main(String[] args) {
    SpringApplication.run(ClaimsExampleApplication.class, args);
  }
}
