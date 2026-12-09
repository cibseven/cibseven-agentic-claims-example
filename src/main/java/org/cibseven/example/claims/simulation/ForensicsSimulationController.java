package org.cibseven.example.claims.simulation;

import static org.cibseven.example.claims.simulation.ClaimsSystemSimulationController.respond;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Simulation of an image forensics service. It recognizes edited images by their checksum: an image counts as
 * edited if its SHA-256 equals that of a test photo whose file name contains "edited". The name under which an image
 * is sent does not matter. The service stores nothing.
 * <p>
 * {@code POST /api/forensics} with {@code {"claimNumber": "...", "images": [{"name", "fileName", "mimeType",
 * "content" (Base64)}]}} answers {@code {"finding": "...", "images": [{"name", "bytes", "edited"}]}}.
 * While the file {@code example.simulation.forensics-outage-marker} exists, the service answers 503, so an outage
 * can be shown or tested; the case continues without a forensic finding.
 */
@RestController
public class ForensicsSimulationController {

  static final String PATH = "/api/forensics";

  /** Upper limit for a request; the photos of a claim are a few megabytes. */
  static final int MAX_REQUEST_BYTES = 32 * 1024 * 1024;

  private final Fixtures fixtures;
  private final ObjectMapper objectMapper;
  private final Path outageMarker;

  public ForensicsSimulationController(Fixtures fixtures, ObjectMapper objectMapper,
      @Value("${example.simulation.forensics-outage-marker}") Path outageMarker) {
    this.fixtures = fixtures;
    this.objectMapper = objectMapper;
    this.outageMarker = outageMarker;
  }

  /** Other methods than POST. */
  @RequestMapping(PATH)
  public ResponseEntity<Object> other() {
    return respond(HttpStatus.METHOD_NOT_ALLOWED, Map.of("finding", "Forensics service: POST only"));
  }

  @PostMapping(PATH)
  public ResponseEntity<Object> check(HttpServletRequest request) throws IOException {
    if (Files.exists(outageMarker)) {
      return respond(HttpStatus.SERVICE_UNAVAILABLE, Map.of("finding", "Forensics service under maintenance"));
    }
    byte[] body = readLimited(request.getInputStream());
    if (body == null) {
      return respond(HttpStatus.CONTENT_TOO_LARGE, Map.of("finding", "Forensics service: request too large"));
    }

    List<String> edited = new ArrayList<>();
    List<Map<String, Object>> images = new ArrayList<>();
    long totalBytes = 0;
    try {
      for (JsonNode image : objectMapper.readTree(body).path("images")) {
        if (!image.path("content").isString()) {
          continue;
        }
        String name = image.path("name").asString("");
        byte[] data = Base64.getDecoder().decode(image.path("content").asString());
        totalBytes += data.length;
        boolean isEdited = fixtures.isEditedPhoto(data);
        if (isEdited) {
          edited.add(name);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("name", name);
        result.put("bytes", data.length);
        result.put("edited", isEdited);
        images.add(result);
      }
    } catch (JacksonException | IllegalArgumentException e) {
      return respond(HttpStatus.BAD_REQUEST, Map.of("finding", "Forensics service: request not readable"));
    }
    if (images.isEmpty()) {
      return respond(HttpStatus.BAD_REQUEST, Map.of("finding", "Forensics service: no images in the request"));
    }

    String finding = images.size() + " photo(s) checked (" + Math.round(totalBytes / 1024.0) + " KB). "
        + (edited.isEmpty()
            ? "No anomalies (simulation)."
            : "Note: " + String.join(", ", edited) + (edited.size() == 1 ? " shows" : " show")
                + " traces of subsequent editing (simulation).");
    Map<String, Object> response = new LinkedHashMap<>();
    response.put("finding", finding);
    response.put("images", images);
    return respond(HttpStatus.OK, response);
  }

  /** The request body, or null if it exceeds {@link #MAX_REQUEST_BYTES}. */
  private static byte[] readLimited(InputStream in) throws IOException {
    byte[] data = in.readNBytes(MAX_REQUEST_BYTES + 1);
    return data.length > MAX_REQUEST_BYTES ? null : data;
  }
}
