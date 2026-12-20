package main

import (
	"database/sql"
	credentials "successhub/internal/password"

	"fmt"
	"github.com/lib/pq"

	"log"
	"os"
)

func seed() error {
	password := os.Getenv("DEMO_PASSWORD")
	if len(password) < 16 {
		return fmt.Errorf("DEMO_PASSWORD must have at least 16 bytes")
	}
	script, err := os.ReadFile("/seed/demo.sql")
	if err != nil {
		return err
	}
	db, err := sql.Open("postgres", "")
	if err != nil {
		return err
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var org string
	err = tx.QueryRow("INSERT INTO organizations(code,name,timezone) VALUES ('demo','架空CSラボ','Asia/Tokyo') ON CONFLICT(code) DO NOTHING RETURNING id").Scan(&org)
	if err == sql.ErrNoRows {
		log.Print("demo already exists, skipping")
		return nil
	}
	if err != nil {
		return err
	}
	for i, role := range []string{"Admin", "Manager", "Member", "Member", "Member"} {
		_, err = tx.Exec(`WITH u AS (INSERT INTO users(email,name,password_hash) VALUES ($1,$2,$3) RETURNING id)
 INSERT INTO organization_members(organization_id,user_id,role,enabled) SELECT $4,id,$5,true FROM u`, fmt.Sprintf("demo%d@example.test", i+1), fmt.Sprintf("デモ担当%d", i+1), credentials.Hash(password), org, role)
		if err != nil {
			return err
		}
	}
	if _, err = tx.Exec("SELECT set_config('demo.base_date',$1,true)", os.Getenv("SEED_DATE")); err != nil {
		return err
	}
	if _, err = tx.Exec(string(script)); err != nil {
		return err
	}
	return tx.Commit()
}
func main() {
	if err := seed(); err != nil {
		if e, ok := err.(*pq.Error); ok {
			log.Fatal("seed failed SQLSTATE ", e.Code, " ", e.Message)
		}
		log.Fatal(err)
	}
}
