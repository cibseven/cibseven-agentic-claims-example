package org.cibseven.example.claims;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;

import org.springframework.beans.factory.InitializingBean;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.EnvironmentAware;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Endpoints the process models call, configured under {@code example.*}. Registered as the bean {@code example},
 * so the models read the values in scripts, e.g. {@code example.claimsSystemUrl}.
 * <p>
 * Without a configured value both point to the simulations in this application, at the address the application
 * listens on: 127.0.0.1 if it listens on all addresses ({@code server.address} unset, 0.0.0.0 or ::), otherwise the
 * address in {@code server.address}; the port is {@code server.port}.
 */
@Component("example")
@ConfigurationProperties(prefix = "example")
public class ExampleProperties implements EnvironmentAware, InitializingBean {

  /** Base URL of the claims system; the intake process reads a claim from {@code <url>/claims/<claim number>}. */
  private String claimsSystemUrl;

  /** URL of the image forensics service; the photo check posts the photos there. */
  private String forensicsUrl;

  private Environment environment;

  public String getClaimsSystemUrl() {
    return claimsSystemUrl;
  }

  public void setClaimsSystemUrl(String claimsSystemUrl) {
    this.claimsSystemUrl = withoutTrailingSlash(claimsSystemUrl);
  }

  public String getForensicsUrl() {
    return forensicsUrl;
  }

  public void setForensicsUrl(String forensicsUrl) {
    this.forensicsUrl = withoutTrailingSlash(forensicsUrl);
  }

  @Override
  public void setEnvironment(Environment environment) {
    this.environment = environment;
  }

  /** Fills in what is not configured: the simulations in this application. */
  @Override
  public void afterPropertiesSet() {
    String base = localBaseUrl(environment.getProperty("server.address"), environment.getProperty("server.port", "8080"));
    if (claimsSystemUrl == null || claimsSystemUrl.isEmpty()) {
      setClaimsSystemUrl(base + "/api/claims-system");
    }
    if (forensicsUrl == null || forensicsUrl.isEmpty()) {
      setForensicsUrl(base + "/api/forensics");
    }
  }

  /**
   * Base URL of this application for calls from itself: 127.0.0.1 if it listens on all addresses (no address, 0.0.0.0
   * or ::), otherwise the address it listens on, which may also be another loopback address such as ::1.
   */
  static String localBaseUrl(String address, String port) {
    String host = "127.0.0.1";
    if (address != null && !address.isBlank()) {
      try {
        InetAddress bound = InetAddress.getByName(address.trim());
        if (!bound.isAnyLocalAddress()) {
          host = bound instanceof Inet6Address ? "[" + bound.getHostAddress().replaceFirst("%.*", "") + "]"
              : bound.getHostAddress();
        }
      } catch (UnknownHostException e) {
        // The web server cannot listen there either and stops with its own message
        host = address.trim();
      }
    }
    return "http://" + host + ":" + port;
  }

  private static String withoutTrailingSlash(String url) {
    if (url == null) {
      return null;
    }
    String trimmed = url.trim();
    return trimmed.endsWith("/") ? trimmed.substring(0, trimmed.length() - 1) : trimmed;
  }
}
