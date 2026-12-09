package org.cibseven.example.claims;

import org.cibseven.bpm.engine.rest.security.auth.ProcessEngineAuthenticationFilter;
import org.cibseven.bpm.engine.rest.security.auth.impl.HttpBasicAuthenticationProvider;
import org.springframework.boot.jersey.autoconfigure.JerseyApplicationPath;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

/**
 * Protects the engine REST API with HTTP Basic against the engine's identity service, as CIB seven Run does with
 * {@code camunda.bpm.run.auth.authentication: basic}. Together with {@code camunda.bpm.authorization.enabled} only
 * users with authorizations (the demo user is an administrator) can use the API.
 */
// Not in the profile "simulations": there is no engine and no user then
@Profile("!simulations")
@Configuration
public class RestApiSecurityConfiguration {

  @Bean
  FilterRegistrationBean<ProcessEngineAuthenticationFilter> restApiAuthenticationFilter(JerseyApplicationPath restPath) {
    FilterRegistrationBean<ProcessEngineAuthenticationFilter> registration =
        new FilterRegistrationBean<>(new ProcessEngineAuthenticationFilter());
    registration.setName("cibseven-rest-authentication");
    registration.addInitParameter("authentication-provider", HttpBasicAuthenticationProvider.class.getName());
    registration.addUrlPatterns(restPath.getUrlMapping());
    return registration;
  }
}
