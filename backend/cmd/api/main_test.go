package main

import (
	"context"
	"net/http/httptest"
	"testing"
)

func TestHealth(t *testing.T) {
	for code, err := range map[int]error{200: nil, 503: context.DeadlineExceeded} {
		w := httptest.NewRecorder()
		router(func(context.Context) error { return err }).ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/health", nil))
		if w.Code != code {
			t.Errorf("got %d want %d", w.Code, code)
		}
	}
}
