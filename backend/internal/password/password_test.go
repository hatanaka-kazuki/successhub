package password

import "testing"

func TestPassword(t *testing.T) {
	const sample = "example-password-for-test"
	a, b := Hash(sample), Hash(sample)
	if a == b || !Verify(a, sample) || Verify(b, "wrong") || Verify("invalid", sample) {
		t.Fatal("password validation failed")
	}
}
