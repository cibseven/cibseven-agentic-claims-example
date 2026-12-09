package org.cibseven.example.claims;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;

import org.cibseven.bpm.engine.ProcessEngine;
import org.cibseven.bpm.engine.identity.User;
import org.cibseven.bpm.engine.impl.cfg.ProcessEngineConfigurationImpl;
import org.cibseven.bpm.engine.impl.digest.PasswordManager;
import org.cibseven.bpm.engine.impl.persistence.entity.UserEntity;
import org.cibseven.bpm.engine.impl.util.EncryptionUtil;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Refuses to start the application if it would listen on an address that other machines can reach while a user can
 * sign in with the documented demo password. Every user who can sign in this way is an administrator in this
 * example, and an administrator can deploy process models with Groovy scripts, that is run code in the application.
 * <p>
 * Runs after the engine has created the demo user and before the web server opens its port. It compares the password
 * hashes of the engine's users with the demo password and does not sign in, so it counts no failed attempt.
 */
// Not in the profile "simulations": there is no engine and no user then
@Profile("!simulations")
@Component
class NetworkExposureCheck implements SmartInitializingSingleton {

  /** The password documented for the demo user (docs/embedded-engine.md, application.yaml). */
  static final String DEMO_PASSWORD = "demo";

  private final ProcessEngine processEngine;
  private final Environment environment;

  NetworkExposureCheck(ProcessEngine processEngine, Environment environment) {
    this.processEngine = processEngine;
    this.environment = environment;
  }

  @Override
  public void afterSingletonsInstantiated() {
    String address = environment.getProperty("server.address");
    String problem = problem(address, reachableFromNetwork(address) ? usersWithDemoPassword() : List.of());
    if (problem != null) {
      throw new IllegalStateException(problem);
    }
  }

  /** Why the application must not start, or null. */
  static String problem(String address, List<String> usersWithDemoPassword) {
    if (!reachableFromNetwork(address) || usersWithDemoPassword.isEmpty()) {
      return null;
    }
    return "Refusing to start: the application would listen on "
        + (address == null || address.isBlank() ? "all network addresses" : address)
        + " and can be reached from other machines, but the user(s) " + String.join(", ", usersWithDemoPassword)
        + " can still sign in with the demo password \"" + DEMO_PASSWORD + "\". An administrator can deploy process "
        + "models with scripts and so run code in this application. Listen on 127.0.0.1 (SERVER_ADDRESS), or change "
        + "the password or delete the user first; see \"Security notes\" in docs/embedded-engine.md.";
  }

  /** True unless the address is a loopback address; no address means all addresses of the machine. */
  static boolean reachableFromNetwork(String address) {
    if (address == null || address.isBlank()) {
      return true;
    }
    try {
      return !InetAddress.getByName(address.trim()).isLoopbackAddress();
    } catch (UnknownHostException e) {
      // The web server could not bind it either; count it as reachable rather than guess
      return true;
    }
  }

  /** IDs of the users whose password is the demo password, compared by hash. */
  List<String> usersWithDemoPassword() {
    ProcessEngineConfigurationImpl configuration =
        (ProcessEngineConfigurationImpl) processEngine.getProcessEngineConfiguration();
    PasswordManager passwords = configuration.getPasswordManager();
    return processEngine.getIdentityService().createUserQuery().list().stream()
        .filter(user -> hasPassword(passwords, user, DEMO_PASSWORD))
        .map(User::getId)
        .toList();
  }

  private static boolean hasPassword(PasswordManager passwords, User user, String password) {
    String hash = user.getPassword();
    String salt = user instanceof UserEntity entity ? entity.getSalt() : null;
    return hash != null && passwords.check(EncryptionUtil.saltPassword(password, salt), hash);
  }
}
