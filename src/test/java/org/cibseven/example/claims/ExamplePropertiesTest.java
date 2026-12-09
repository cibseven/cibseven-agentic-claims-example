package org.cibseven.example.claims;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

/**
 * The default endpoints point to the simulations in this application at an address the application can reach itself:
 * with server.address set to a specific address, "localhost" would not answer.
 */
class ExamplePropertiesTest {

  @Test
  void callsItselfOnLoopbackUnlessItListensOnASpecificAddress() {
    for (String allAddresses : new String[] {null, "", "0.0.0.0", "::"}) {
      assertThat(ExampleProperties.localBaseUrl(allAddresses, "8070")).as(allAddresses).isEqualTo("http://127.0.0.1:8070");
    }
    assertThat(ExampleProperties.localBaseUrl("127.0.0.1", "8070")).isEqualTo("http://127.0.0.1:8070");
    assertThat(ExampleProperties.localBaseUrl("::1", "8070")).isEqualTo("http://[0:0:0:0:0:0:0:1]:8070");
    assertThat(ExampleProperties.localBaseUrl(" 192.168.10.20 ", "8071")).isEqualTo("http://192.168.10.20:8071");
  }

  @Test
  void configuredEndpointsWinAndTheOthersFollowTheAddress() {
    ExampleProperties example = new ExampleProperties();
    example.setEnvironment(new MockEnvironment().withProperty("server.address", "192.168.10.20")
        .withProperty("server.port", "9000"));
    example.setForensicsUrl("https://forensics.example/api/");

    example.afterPropertiesSet();

    assertThat(example.getClaimsSystemUrl()).isEqualTo("http://192.168.10.20:9000/api/claims-system");
    assertThat(example.getForensicsUrl()).isEqualTo("https://forensics.example/api");
  }
}
