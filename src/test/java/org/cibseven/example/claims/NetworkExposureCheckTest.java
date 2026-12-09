package org.cibseven.example.claims;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.UUID;

import org.cibseven.bpm.engine.IdentityService;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;

/**
 * The application refuses to start on an address other machines can reach while a user still has the demo password.
 * The tests that expect a refusal never get as far as opening a port; the others listen on 127.0.0.1 only. Each start
 * uses an in-memory database of its own, which outlives the start, like the data folder.
 */
class NetworkExposureCheckTest {

  private static final String STRONG_PASSWORD = "a-password-that-is-not-the-demo-one";

  @Test
  void onlyLoopbackAddressesCountAsNotReachable() {
    assertThat(NetworkExposureCheck.reachableFromNetwork("127.0.0.1")).isFalse();
    assertThat(NetworkExposureCheck.reachableFromNetwork("127.0.0.2")).isFalse();
    assertThat(NetworkExposureCheck.reachableFromNetwork("::1")).isFalse();
    assertThat(NetworkExposureCheck.reachableFromNetwork(" localhost ")).isFalse();
    // No address (Spring Boot then listens on all of them), the wildcard addresses and a specific one
    assertThat(NetworkExposureCheck.reachableFromNetwork(null)).isTrue();
    assertThat(NetworkExposureCheck.reachableFromNetwork("")).isTrue();
    assertThat(NetworkExposureCheck.reachableFromNetwork("0.0.0.0")).isTrue();
    assertThat(NetworkExposureCheck.reachableFromNetwork("::")).isTrue();
    assertThat(NetworkExposureCheck.reachableFromNetwork("192.168.10.20")).isTrue();
  }

  @Test
  void refusesOnlyTheCombinationOfAReachableAddressAndTheDemoPassword() {
    assertThat(NetworkExposureCheck.problem("127.0.0.1", List.of("demo"))).isNull();
    assertThat(NetworkExposureCheck.problem("0.0.0.0", List.of())).isNull();
    assertThat(NetworkExposureCheck.problem("0.0.0.0", List.of("demo"))).startsWith("Refusing to start")
        .contains("0.0.0.0", "user(s) demo");
    assertThat(NetworkExposureCheck.problem(null, List.of("demo", "alice"))).contains("all network addresses",
        "demo, alice");
  }

  @Test
  void refusesToStartOnAllAddressesWithTheDefaultCredentials() {
    assertThatThrownBy(() -> start(newDatabase(), "0.0.0.0").close())
        .isInstanceOf(IllegalStateException.class)
        .hasMessageStartingWith("Refusing to start: the application would listen on 0.0.0.0")
        .hasMessageContaining("user(s) demo can still sign in");
  }

  /**
   * The data folder was created with the demo credentials, and the application is then started with EXAMPLE_USER and
   * EXAMPLE_PASSWORD of its own. That only adds a second administrator; demo keeps its password, so the application
   * still refuses to start until demo is gone.
   */
  @Test
  void anOldDemoUserInTheDataFolderStillBlocksTheStartUntilItIsDeleted() {
    String database = newDatabase();
    start(database, "127.0.0.1").close();

    assertThatThrownBy(() -> start(database, "0.0.0.0", "--EXAMPLE_USER=alice",
        "--EXAMPLE_PASSWORD=" + STRONG_PASSWORD).close())
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("user(s) demo can still sign in");

    try (ConfigurableApplicationContext context = start(database, "127.0.0.1", "--EXAMPLE_USER=alice",
        "--EXAMPLE_PASSWORD=" + STRONG_PASSWORD)) {
      NetworkExposureCheck check = context.getBean(NetworkExposureCheck.class);
      IdentityService identity = context.getBean(IdentityService.class);
      // The comparison by hash: demo is found, alice with another password is not
      assertThat(identity.createUserQuery().list()).extracting(u -> u.getId()).containsExactlyInAnyOrder("demo", "alice");
      assertThat(check.usersWithDemoPassword()).containsExactly("demo");

      identity.deleteUser("demo");
      assertThat(check.usersWithDemoPassword()).isEmpty();
      assertThat(NetworkExposureCheck.problem("0.0.0.0", check.usersWithDemoPassword())).isNull();
      // Comparing hashes signs nobody in: no failed attempt counted for alice
      assertThat(identity.checkPassword("alice", STRONG_PASSWORD)).isTrue();
    }
  }

  private static String newDatabase() {
    return "exposure-" + UUID.randomUUID();
  }

  private static ConfigurableApplicationContext start(String database, String address, String... more) {
    List<String> args = new java.util.ArrayList<>(List.of(
        "--spring.datasource.url=jdbc:h2:mem:" + database + ";DB_CLOSE_DELAY=-1",
        "--server.address=" + address,
        "--server.port=0",
        "--camunda.bpm.job-execution.enabled=false",
        "--example.simulation.forensics-outage-marker=target/test-forensics-outage-exposure"));
    args.addAll(List.of(more));
    return new SpringApplicationBuilder(ClaimsExampleApplication.class).run(args.toArray(String[]::new));
  }
}
