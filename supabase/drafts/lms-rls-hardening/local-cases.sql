BEGIN;
SELECT set_config('fixture.expected', :'expected', true);
INSERT INTO public.users (id,email,full_name,role) VALUES
  (pg_temp.id(21,1),'rls1@example.test','Admin','admin'),
  (pg_temp.id(21,2),'rls2@example.test','Mentor','mentor'),
  (pg_temp.id(21,3),'rls3@example.test','Learner','siswa'),
  (pg_temp.id(21,4),'rls4@example.test','Buyer',NULL),
  (pg_temp.id(21,5),'rls5@example.test','Failed','siswa'),
  (pg_temp.id(21,6),'rls6@example.test','Withdrawn','siswa');
INSERT INTO public.batches (id,name) VALUES (pg_temp.id(22,1),'Own'),(pg_temp.id(22,2),'Other'),(pg_temp.id(22,3),'Inactive');
INSERT INTO public.batch_mentors VALUES (pg_temp.id(22,1),pg_temp.id(21,2));
INSERT INTO public.enrollments (id,batch_id,user_id,status,enrollment_source,tier) VALUES
  (pg_temp.id(23,1),pg_temp.id(22,1),pg_temp.id(21,3),'aktif','manual_admin','bootcamp'),
  (pg_temp.id(23,2),pg_temp.id(22,3),pg_temp.id(21,3),'lulus','manual_admin','bootcamp'),
  (pg_temp.id(23,3),pg_temp.id(22,1),pg_temp.id(21,4),'aktif','manual_admin','bootcamp'),
  (pg_temp.id(23,4),pg_temp.id(22,1),pg_temp.id(21,5),'tidak lulus','manual_admin','bootcamp'),
  (pg_temp.id(23,5),pg_temp.id(22,1),pg_temp.id(21,6),'mengundurkan diri','manual_admin','bootcamp');
INSERT INTO public.sessions (id,batch_id,order_number,title,format) VALUES
  (pg_temp.id(24,1),pg_temp.id(22,1),1,'Own','online'),(pg_temp.id(24,2),pg_temp.id(22,2),1,'Other','online'),
  (pg_temp.id(24,3),pg_temp.id(22,3),1,'Inactive','online');
INSERT INTO public.materials (id,session_id,title,type,content_url,order_number)
  SELECT pg_temp.id(25,n),pg_temp.id(24,n),'Material','video','https://example.test',1 FROM generate_series(1,3) n;
INSERT INTO public.tasks (id,session_id,title,deadline,order_number,is_bnsp)
  SELECT pg_temp.id(26,n),pg_temp.id(24,n),'Task',now(),1,false FROM generate_series(1,3) n;
INSERT INTO public.quizzes (id,session_id,title,order_number,is_bnsp)
  SELECT pg_temp.id(27,n),pg_temp.id(24,n),'Quiz',1,false FROM generate_series(1,3) n;
INSERT INTO public.quiz_questions (quiz_id,question_text,type,correct_answer,order_number)
  VALUES (pg_temp.id(27,1),'Question','mcq','private',1);
INSERT INTO public.quiz_questions (quiz_id,question_text,type,correct_answer,order_number)
  VALUES (pg_temp.id(27,3),'Graduated question','mcq','private',1);
-- Own history in the graduated (lulus) batch, seeded as owner.
INSERT INTO public.attendances(session_id,user_id,source) VALUES (pg_temp.id(24,3),pg_temp.id(21,3),'roll_call_online');
INSERT INTO public.task_submissions(task_id,user_id,file_url,submission_type) VALUES (pg_temp.id(26,3),pg_temp.id(21,3),'https://example.test','link');
INSERT INTO public.material_progress(material_id,user_id,is_completed) VALUES (pg_temp.id(25,3),pg_temp.id(21,3),true);
INSERT INTO public.quiz_attempts(quiz_id,user_id,score,is_passed,attempt_number) VALUES (pg_temp.id(27,3),pg_temp.id(21,3),80,true,1);

CREATE FUNCTION pg_temp.expect_delta(actual bigint, red bigint, green bigint, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.ok(actual = CASE current_setting('fixture.expected') WHEN 'red' THEN red ELSE green END,
    current_setting('fixture.expected') || ': ' || label || ' (observed ' || actual || ')');
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',pg_temp.id(21,3)::text,true);
SELECT pg_temp.expect_delta(count(*),3,2,'student session visibility (active + graduated, not other batch)') FROM public.sessions WHERE id = ANY(ARRAY[pg_temp.id(24,1),pg_temp.id(24,2),pg_temp.id(24,3)]);
SELECT pg_temp.expect_delta(count(*),3,2,'student batch visibility (active + graduated, not other batch)') FROM public.batches WHERE id = ANY(ARRAY[pg_temp.id(22,1),pg_temp.id(22,2),pg_temp.id(22,3)]);
SELECT pg_temp.expect_delta(count(*),3,2,'student material visibility (active + graduated, not other batch)') FROM public.materials WHERE id = ANY(ARRAY[pg_temp.id(25,1),pg_temp.id(25,2),pg_temp.id(25,3)]);
SELECT pg_temp.expect_delta(count(*),3,2,'student quiz visibility (active + graduated, not other batch)') FROM public.quizzes WHERE id = ANY(ARRAY[pg_temp.id(27,1),pg_temp.id(27,2),pg_temp.id(27,3)]);
SELECT pg_temp.expect_delta(count(*),3,2,'student task visibility (active + graduated, not other batch)') FROM public.tasks WHERE id = ANY(ARRAY[pg_temp.id(26,1),pg_temp.id(26,2),pg_temp.id(26,3)]);
SELECT pg_temp.expect_delta(count(*),1,0,'student answer key visibility') FROM public.quiz_questions WHERE quiz_id = pg_temp.id(27,1);
SELECT pg_temp.expect_delta(count(*),1,0,'graduated answer key visibility') FROM public.quiz_questions WHERE quiz_id = pg_temp.id(27,3);
SELECT pg_temp.expect_delta(count(*),1,1,'graduated reads own attendance') FROM public.attendances WHERE session_id = pg_temp.id(24,3);
SELECT pg_temp.expect_delta(count(*),1,1,'graduated reads own submission') FROM public.task_submissions WHERE task_id = pg_temp.id(26,3);
SELECT pg_temp.expect_delta(count(*),1,1,'graduated reads own material progress') FROM public.material_progress WHERE material_id = pg_temp.id(25,3);
SELECT pg_temp.expect_delta(count(*),1,1,'graduated reads own quiz attempt') FROM public.quiz_attempts WHERE quiz_id = pg_temp.id(27,3);
SELECT pg_temp.expect_delta(count(*),1,1,'graduated reads own enrollment history') FROM public.enrollments WHERE id = pg_temp.id(23,2);
SELECT pg_temp.expect_delta(count(*),0,0,'student reads no other-batch attendance') FROM public.attendances WHERE session_id = pg_temp.id(24,2);
DO $$
DECLARE admitted boolean;
BEGIN
  FOR n IN 1..3 LOOP
    admitted := true;
    BEGIN
      CASE n
        WHEN 1 THEN INSERT INTO public.attendances(session_id,user_id,source) VALUES (pg_temp.id(24,3),pg_temp.id(21,3),'roll_call_online');
        WHEN 2 THEN INSERT INTO public.task_submissions(task_id,user_id,file_url,submission_type) VALUES (pg_temp.id(26,3),pg_temp.id(21,3),'https://example.test','link');
        WHEN 3 THEN INSERT INTO public.material_progress(material_id,user_id,is_completed) VALUES (pg_temp.id(25,3),pg_temp.id(21,3),true);
      END CASE;
    EXCEPTION WHEN insufficient_privilege THEN admitted := false;
      WHEN unique_violation THEN admitted := true;
    END;
    PERFORM pg_temp.expect_delta(admitted::int,1,0,(ARRAY['graduated check-in','graduated submission','graduated progress insert'])[n]);
  END LOOP;
END $$;
WITH changes AS (UPDATE public.material_progress SET is_completed=false WHERE material_id = pg_temp.id(25,3) RETURNING id)
  SELECT pg_temp.expect_delta(count(*),2,0,'graduated progress update (red also hits the duplicate row inserted above)') FROM changes;
WITH changes AS (UPDATE public.enrollments SET status='aktif' WHERE id = pg_temp.id(23,2) RETURNING id)
  SELECT pg_temp.expect_delta(count(*),1,0,'graduated cannot reactivate own enrollment') FROM changes;
WITH changes AS (UPDATE public.sessions SET title = 'Changed' WHERE id = pg_temp.id(24,2) RETURNING id)
  SELECT pg_temp.expect_delta(count(*),1,0,'student other batch session update') FROM changes;
WITH changes AS (UPDATE public.enrollments SET tier='expert' WHERE id = pg_temp.id(23,1) RETURNING id)
  SELECT pg_temp.expect_delta(count(*),1,0,'student self tier update') FROM changes;
WITH changes AS (UPDATE public.enrollments SET status='lulus' WHERE id = pg_temp.id(23,1) RETURNING id)
  SELECT pg_temp.expect_delta(count(*),1,0,'student self status update') FROM changes;
INSERT INTO public.attendances(id,session_id,user_id,source) VALUES (pg_temp.id(28,1),pg_temp.id(24,1),pg_temp.id(21,3),'roll_call_online');
INSERT INTO public.task_submissions(task_id,user_id,file_url,submission_type) VALUES (pg_temp.id(26,1),pg_temp.id(21,3),'https://example.test','link');
INSERT INTO public.material_progress(material_id,user_id,is_completed) VALUES (pg_temp.id(25,1),pg_temp.id(21,3),true);
DO $$
DECLARE admitted boolean;
BEGIN
  FOR n IN 1..3 LOOP
    admitted := true;
    BEGIN
      CASE n
        WHEN 1 THEN INSERT INTO public.attendances(session_id,user_id,source) VALUES (pg_temp.id(24,2),pg_temp.id(21,3),'roll_call_online');
        WHEN 2 THEN INSERT INTO public.task_submissions(task_id,user_id,file_url,submission_type,feedback) VALUES (pg_temp.id(26,1),pg_temp.id(21,3),'https://example.test','link','not teacher feedback');
        WHEN 3 THEN INSERT INTO public.quiz_attempts(quiz_id,user_id,score,is_passed,attempt_number) VALUES (pg_temp.id(27,1),pg_temp.id(21,3),100,true,1);
      END CASE;
    EXCEPTION WHEN insufficient_privilege THEN admitted := false;
    END;
    PERFORM pg_temp.expect_delta(admitted::int,1,0,(ARRAY['cross-batch check-in','student-supplied feedback','student-supplied quiz score'])[n]);
  END LOOP;
END $$;
SELECT set_config('request.jwt.claim.sub',pg_temp.id(21,5)::text,true);
SELECT pg_temp.expect_delta(count(*),3,0,'tidak lulus student sees no session') FROM public.sessions WHERE id = ANY(ARRAY[pg_temp.id(24,1),pg_temp.id(24,2),pg_temp.id(24,3)]);
SELECT pg_temp.expect_delta(count(*),3,0,'tidak lulus student sees no batch') FROM public.batches WHERE id = ANY(ARRAY[pg_temp.id(22,1),pg_temp.id(22,2),pg_temp.id(22,3)]);
SELECT set_config('request.jwt.claim.sub',pg_temp.id(21,6)::text,true);
SELECT pg_temp.expect_delta(count(*),3,0,'mengundurkan diri student sees no session') FROM public.sessions WHERE id = ANY(ARRAY[pg_temp.id(24,1),pg_temp.id(24,2),pg_temp.id(24,3)]);
SELECT pg_temp.expect_delta(count(*),3,0,'mengundurkan diri student sees no batch') FROM public.batches WHERE id = ANY(ARRAY[pg_temp.id(22,1),pg_temp.id(22,2),pg_temp.id(22,3)]);
SELECT set_config('request.jwt.claim.sub',pg_temp.id(21,2)::text,true);
SELECT pg_temp.expect_delta(count(*),3,1,'mentor session visibility') FROM public.sessions WHERE id = ANY(ARRAY[pg_temp.id(24,1),pg_temp.id(24,2),pg_temp.id(24,3)]);
WITH changes AS (UPDATE public.sessions SET title='Mentor changed' WHERE id = ANY(ARRAY[pg_temp.id(24,1),pg_temp.id(24,2)]) RETURNING id)
  SELECT pg_temp.expect_delta(count(*),2,1,'mentor updates only assigned sessions') FROM changes;
INSERT INTO public.manual_grades(enrollment_id,component_name,score,graded_by) VALUES (pg_temp.id(23,1),'Check',72,pg_temp.id(21,2));
SELECT set_config('request.jwt.claim.sub',pg_temp.id(21,1)::text,true);
SELECT pg_temp.expect_delta(count(*),3,3,'admin sees every test session') FROM public.sessions WHERE id = ANY(ARRAY[pg_temp.id(24,1),pg_temp.id(24,2),pg_temp.id(24,3)]);
WITH changes AS (UPDATE public.enrollments SET tier='complete',status='aktif' WHERE id = pg_temp.id(23,1) RETURNING id)
  SELECT pg_temp.expect_delta(count(*),1,1,'admin updates enrollment') FROM changes;
INSERT INTO public.audit_logs(user_id,action_type,entity_type,entity_id) VALUES (pg_temp.id(21,1),'test','enrollment',pg_temp.id(23,1));
SELECT set_config('request.jwt.claim.sub',pg_temp.id(21,4)::text,true);
SELECT pg_temp.expect_delta(count(*),0,0,'NULL-role buyer sees no batch despite active enrollment') FROM public.batches;
SELECT pg_temp.expect_delta(count(*),0,0,'NULL-role buyer sees no LMS enrollment') FROM public.enrollments;
SELECT pg_temp.expect_delta(count(*),0,0,'NULL-role buyer sees no session') FROM public.sessions;
SELECT pg_temp.expect_delta(has_table_privilege('public.sessions','TRUNCATE')::int,1,0,'client cannot bypass row policies via TRUNCATE');
RESET ROLE;
ROLLBACK;
