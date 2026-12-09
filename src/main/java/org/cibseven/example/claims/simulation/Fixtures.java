package org.cibseven.example.claims.simulation;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.Set;

import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;

/**
 * Test documents of the simulated systems: photos and claim reports from {@code fixtures/} (packaged on the
 * classpath under {@code fixtures/}). All names, contracts and number plates in them are invented.
 */
@Component
public class Fixtures {

  /** Photos whose file name contains this marker count as edited for the forensics simulation. */
  static final String EDITED_MARKER = "edited";

  private final Set<String> editedPhotoHashes;

  public Fixtures() {
    this.editedPhotoHashes = Set.copyOf(hashesOf("classpath:fixtures/*" + EDITED_MARKER + "*"));
  }

  /** Content of a fixture file, read on every call. */
  public byte[] read(String fileName) {
    try (InputStream in = new ClassPathResource("fixtures/" + fileName).getInputStream()) {
      return in.readAllBytes();
    } catch (IOException e) {
      throw new UncheckedIOException("Fixture " + fileName + " is missing", e);
    }
  }

  /** True if the image is byte-identical to one of the edited test photos (SHA-256), whatever its name. */
  public boolean isEditedPhoto(byte[] image) {
    return editedPhotoHashes.contains(sha256(image));
  }

  private static Set<String> hashesOf(String pattern) {
    try {
      Set<String> hashes = new HashSet<>();
      for (Resource resource : new PathMatchingResourcePatternResolver().getResources(pattern)) {
        try (InputStream in = resource.getInputStream()) {
          hashes.add(sha256(in.readAllBytes()));
        }
      }
      return hashes;
    } catch (IOException e) {
      throw new UncheckedIOException("Cannot read the fixtures " + pattern, e);
    }
  }

  static String sha256(byte[] data) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
