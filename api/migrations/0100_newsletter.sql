-- A weekly digest is frozen at first execution, even when it contains no changes.
IF SCHEMA_ID(N'newsletter') IS NULL EXEC(N'CREATE SCHEMA newsletter');
GO

CREATE TABLE newsletter.issue (
  week_start date NOT NULL CONSTRAINT pk_newsletter_issue PRIMARY KEY,
  entry_ids nvarchar(max) NOT NULL
    CONSTRAINT ck_newsletter_issue_entry_ids CHECK (ISJSON(entry_ids) = 1),
  recipient_hashes nvarchar(max) NULL
    CONSTRAINT ck_newsletter_issue_recipient_hashes CHECK (ISJSON(recipient_hashes) = 1),
  status varchar(24) NOT NULL
    CONSTRAINT ck_newsletter_issue_status CHECK (status IN ('frozen', 'generating', 'generation_failed', 'ready', 'empty', 'complete', 'superseded')),
  highlights nvarchar(max) NULL
    CONSTRAINT ck_newsletter_issue_highlights CHECK (highlights IS NULL OR ISJSON(highlights) = 1),
  generation_attempt uniqueidentifier NULL,
  generation_attempted_at datetime2(3) NULL,
  created_at datetime2(3) NOT NULL CONSTRAINT df_newsletter_issue_created DEFAULT SYSUTCDATETIME(),
  updated_at datetime2(3) NOT NULL CONSTRAINT df_newsletter_issue_updated DEFAULT SYSUTCDATETIME(),
  version rowversion NOT NULL
);
GO

CREATE TABLE newsletter.delivery (
  week_start date NOT NULL,
  recipient_hash char(64) NOT NULL,
  status varchar(16) NOT NULL
    CONSTRAINT ck_newsletter_delivery_status CHECK (status IN ('attempted', 'sent', 'uncertain', 'failed', 'retryable')),
  attempted_at datetime2(3) NOT NULL CONSTRAINT df_newsletter_delivery_attempted DEFAULT SYSUTCDATETIME(),
  sent_at datetime2(3) NULL,
  retry_after datetime2(3) NULL,
  version rowversion NOT NULL,
  CONSTRAINT pk_newsletter_delivery PRIMARY KEY (week_start, recipient_hash),
  CONSTRAINT fk_newsletter_delivery_issue FOREIGN KEY (week_start) REFERENCES newsletter.issue(week_start)
);
GO
