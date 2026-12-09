-- Story 28: one word for the thing. Copy stored in or written by the database
-- still said "itinerary". Nothing is deleted; only that word is reworded.

-- 1. The seeded "about" copy. Only the seeded phrases are touched, so anything
--    an admin has since rewritten is left as it is.
UPDATE site_content
SET body = replace(body, 'publish an itinerary in their own voice', 'publish a trip in their own voice')
WHERE key = 'about.auteur'
  AND body LIKE '%publish an itinerary in their own voice%';

UPDATE site_content
SET body = replace(body, 'a set of auteurs and their itineraries that come out together', 'a set of auteurs and their trips that come out together')
WHERE key = 'about.season'
  AND body LIKE '%a set of auteurs and their itineraries that come out together%';

-- 2. Notifications written by triggers name the type from now on.
CREATE OR REPLACE FUNCTION public.create_like_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  itinerary_owner_id UUID;
  itinerary_title TEXT;
  itinerary_kind TEXT;
  liker_name TEXT;
BEGIN
  -- Only proceed if this is a like (not a save)
  IF NEW.type IS NULL OR NEW.type != 'like' THEN
    RETURN NEW;
  END IF;

  -- Get the owner, title and type
  SELECT user_id, title, kind INTO itinerary_owner_id, itinerary_title, itinerary_kind
  FROM itineraries
  WHERE id = NEW.itinerary_id;

  -- Get the name of the user who liked
  SELECT COALESCE(name, username, email) INTO liker_name
  FROM profiles
  WHERE id = NEW.user_id;

  -- Only notify if someone else liked (not self-liking)
  IF itinerary_owner_id IS NOT NULL AND itinerary_owner_id != NEW.user_id THEN
    INSERT INTO notifications (
      user_id,
      type,
      title,
      message,
      link_url,
      is_read,
      created_at
    ) VALUES (
      itinerary_owner_id,
      'like',
      'New like on your ' || CASE WHEN itinerary_kind = 'event' THEN 'event' ELSE 'trip' END,
      COALESCE(liker_name, 'Someone') || ' liked "' || itinerary_title || '"',
      '/event/' || NEW.itinerary_id,
      false,
      NOW()
    );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_share_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
    DECLARE
      itinerary_owner_id UUID;
      itinerary_title TEXT;
      itinerary_kind TEXT;
      sharer_name TEXT;
    BEGIN
      -- Only proceed if there's a target_user_id (direct share)
      IF NEW.target_user_id IS NULL THEN
        RETURN NEW;
      END IF;

      -- Get the owner, title and type
      SELECT user_id, title, kind INTO itinerary_owner_id, itinerary_title, itinerary_kind
      FROM itineraries
      WHERE id = NEW.itinerary_id;

      -- Get the name of the user who shared
      SELECT COALESCE(name, username, email) INTO sharer_name
      FROM profiles
      WHERE id = NEW.shared_by;

      -- Notify the user who received the share
      INSERT INTO notifications (
        user_id,
        type,
        title,
        message,
        link_url,
        is_read,
        created_at
      ) VALUES (
        NEW.target_user_id,
        'share',
        'Someone shared ' || CASE WHEN itinerary_kind = 'event' THEN 'an event' ELSE 'a trip' END || ' with you',
        COALESCE(sharer_name, 'Someone') || ' shared "' || itinerary_title || '" with you',
        '/event/' || NEW.itinerary_id,
        false,
        NOW()
      );

      RETURN NEW;
    END;
    $function$;

-- 3. Notifications already sent. Only the fixed wording the app wrote is
--    changed; names and titles inside the text are left alone. The type comes
--    from the trip or event the notification links to ("trip" if it is gone).
WITH noun AS (
  SELECT n.id,
         CASE WHEN i.kind = 'event' THEN 'event' ELSE 'trip' END AS word
  FROM notifications n
  LEFT JOIN itineraries i
    ON n.link_url ~ '^/event/[0-9a-f-]{36}$'
   AND i.id = substring(n.link_url from 8)::uuid
  WHERE n.title IN ('Itinerary Published!', 'New like on your itinerary', 'Someone shared an itinerary with you')
     OR n.title LIKE '% commented on your itinerary'
     OR n.message LIKE 'Your itinerary "%'
)
UPDATE notifications n
SET title = CASE
      WHEN n.title = 'Itinerary Published!' THEN initcap(noun.word) || ' Published!'
      WHEN n.title = 'New like on your itinerary' THEN 'New like on your ' || noun.word
      WHEN n.title = 'Someone shared an itinerary with you'
        THEN 'Someone shared ' || CASE WHEN noun.word = 'event' THEN 'an event' ELSE 'a trip' END || ' with you'
      WHEN n.title LIKE '% commented on your itinerary'
        THEN left(n.title, length(n.title) - length('itinerary')) || noun.word
      ELSE n.title
    END,
    message = CASE
      WHEN n.message LIKE 'Your itinerary "%' THEN 'Your ' || noun.word || substring(n.message from length('Your itinerary') + 1)
      ELSE n.message
    END
FROM noun
WHERE noun.id = n.id;

-- 4. Older "published" notices took their word from the create form, which
--    could disagree with the stored type. Make the sentence match the title.
UPDATE notifications
SET message = 'Your trip' || substring(message from length('Your event') + 1)
WHERE title = 'Trip Published!' AND message LIKE 'Your event "%';

UPDATE notifications
SET message = 'Your event' || substring(message from length('Your trip') + 1)
WHERE title = 'Event Published!' AND message LIKE 'Your trip "%';
