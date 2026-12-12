import { Pipe, PipeTransform } from '@angular/core';
import { doctorTitle } from '@lab-shared/models';

/**
 * A referring doctor's name as shown: `{{ doctor.name | doctorTitle }}` — «ا.د»
 * in front when the name has no title of its own (`doctorTitle`). Display only:
 * never bind it into a field that saves, or the title becomes part of the name.
 */
@Pipe({ name: 'doctorTitle', pure: true })
export class DoctorTitlePipe implements PipeTransform {
  transform(name: string | null | undefined): string {
    return doctorTitle(name);
  }
}
